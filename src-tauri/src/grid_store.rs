//! Saved Grid wizard configurations (PLAN UX-22 Grid Generator, release 2): bounded, atomic save and validated reopen of
//! `<app data>/grids/<id>.grid.json`. The file holds the grid's lines and options and the record of its last run (the cell
//! results with their files and signatures, used to resume). It stores and returns the text only; nothing is submitted,
//! resubmitted or granted. The structural check here is shallow; the frontend validates the full shape again.
use serde_json::Value;
use std::{
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};

const FORMAT: &str = "deas-grid-config";
const VERSION: u64 = 1;
const MAX_BYTES: usize = 16 * 1024 * 1024;
const MAX_GRIDS: usize = 500;
const MAX_LINES: usize = 6;
const SUFFIX: &str = ".grid.json";
static WRITE: Mutex<()> = Mutex::new(());

fn id_ok(s: &str) -> bool {
    (1..=80).contains(&s.len())
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}
fn path(dir: &Path, id: &str) -> Result<PathBuf, String> {
    if id_ok(id) {
        Ok(dir.join(format!("{id}{SUFFIX}")))
    } else {
        Err("GRID_STORE_ID".into())
    }
}
/// Format, version, id, a name of at most 120 characters and at most six lines; a newer version is refused, never rewritten.
pub fn parse(text: &str) -> Result<Value, String> {
    if text.len() > MAX_BYTES {
        return Err("GRID_STORE_TOO_LARGE".into());
    }
    let v: Value = serde_json::from_str(text).map_err(|_| "GRID_STORE_MALFORMED".to_string())?;
    if v["format"] != FORMAT {
        return Err("GRID_STORE_MALFORMED".into());
    }
    match v["version"].as_u64() {
        Some(VERSION) => {}
        Some(n) if n > VERSION => return Err("GRID_STORE_NEWER".into()),
        _ => return Err("GRID_STORE_MALFORMED".into()),
    }
    let name_ok = v["name"].as_str().is_some_and(|n| {
        (1..=120).contains(&n.chars().count()) && !n.chars().any(char::is_control)
    });
    let lines_ok = v["lines"].as_array().is_some_and(|l| l.len() <= MAX_LINES);
    if !v["id"].as_str().is_some_and(id_ok) || !name_ok || !lines_ok {
        return Err("GRID_STORE_MALFORMED".into());
    }
    Ok(v)
}
fn names(dir: &Path) -> Vec<(String, PathBuf)> {
    let Ok(read) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out: Vec<_> = read
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            let id = name.strip_suffix(SUFFIX)?.to_owned();
            (id_ok(&id) && e.file_type().ok()?.is_file()).then(|| (id, e.path()))
        })
        .collect();
    out.sort();
    out
}
/// One entry per usable grid (id, name, last-run cell counts, modification time); damaged files are counted, not listed.
pub fn list(dir: &Path) -> Value {
    let (mut grids, mut damaged) = (Vec::new(), 0u32);
    for (id, p) in names(dir).into_iter().take(MAX_GRIDS) {
        let parsed = std::fs::metadata(&p)
            .ok()
            .filter(|m| m.len() <= MAX_BYTES as u64)
            .zip(std::fs::read_to_string(&p).ok())
            .and_then(|(m, t)| parse(&t).ok().map(|v| (m, v)));
        match parsed {
            Some((meta, v)) => {
                let updated = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map_or(0, |d| d.as_secs());
                let cells = v["last"]["cells"].as_array();
                let done = cells.map_or(0, |c| c.iter().filter(|c| c["state"] == "done").count());
                grids.push(serde_json::json!({ "id": id, "name": v["name"], "media": v["last"]["media"], "cells": cells.map_or(0, Vec::len), "done": done, "updated": updated }));
            }
            None => damaged += 1,
        }
    }
    serde_json::json!({ "grids": grids, "damaged": damaged })
}
pub fn open(dir: &Path, id: &str) -> Result<String, String> {
    let target = path(dir, id)?;
    let meta = std::fs::metadata(&target).map_err(|_| "GRID_STORE_NOT_FOUND".to_string())?;
    if meta.len() > MAX_BYTES as u64 {
        return Err("GRID_STORE_TOO_LARGE".into());
    }
    let text = std::fs::read_to_string(&target).map_err(|_| "GRID_STORE_READ".to_string())?;
    parse(&text)?;
    Ok(text)
}
/// Writes through a partial file and a rename, so a crash never leaves half a grid; returns the id.
pub fn save(dir: &Path, text: &str) -> Result<String, String> {
    let v = parse(text)?;
    let id = v["id"].as_str().unwrap_or_default().to_owned();
    let target = path(dir, &id)?;
    let _guard = WRITE.lock().unwrap_or_else(|e| e.into_inner());
    std::fs::create_dir_all(dir).map_err(|_| "GRID_STORE_WRITE".to_string())?;
    if !target.exists() && names(dir).len() >= MAX_GRIDS {
        return Err("GRID_STORE_LIMIT".into());
    }
    let partial = dir.join(format!(".{id}.partial"));
    let written = (|| -> std::io::Result<()> {
        let mut f = std::fs::File::create(&partial)?;
        f.write_all(text.as_bytes())?;
        f.sync_all()?;
        std::fs::rename(&partial, &target)
    })();
    if written.is_err() {
        let _ = std::fs::remove_file(&partial);
        return Err("GRID_STORE_WRITE".into());
    }
    Ok(id)
}
/// Removes the saved configuration only; rendered cells and export folders stay where they are.
pub fn delete(dir: &Path, id: &str) -> Result<(), String> {
    let target = path(dir, id)?;
    let _guard = WRITE.lock().unwrap_or_else(|e| e.into_inner());
    std::fs::remove_file(&target).map_err(|_| "GRID_STORE_NOT_FOUND".to_string())
}

fn dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    app.path()
        .app_data_dir()
        .map(|d| d.join("grids"))
        .map_err(|_| "GRID_STORE_UNAVAILABLE".to_string())
}
fn logged<T>(op: &str, r: Result<T, String>) -> Result<T, String> {
    if let Err(code) = &r {
        crate::logs::push(
            crate::logs::Source::Deas,
            &format!("WARN: Grid wizard operation={op} failed code={code}"),
        );
    }
    r
}
#[tauri::command]
pub fn native_grid_list(app: tauri::AppHandle) -> Result<Value, String> {
    logged("list", dir(&app).map(|d| list(&d)))
}
#[tauri::command]
pub fn native_grid_open(app: tauri::AppHandle, id: String) -> Result<String, String> {
    logged("open", dir(&app).and_then(|d| open(&d, &id)))
}
#[tauri::command]
pub fn native_grid_save(app: tauri::AppHandle, grid: String) -> Result<String, String> {
    logged("save", dir(&app).and_then(|d| save(&d, &grid)))
}
#[tauri::command]
pub fn native_grid_delete(app: tauri::AppHandle, id: String) -> Result<(), String> {
    logged("delete", dir(&app).and_then(|d| delete(&d, &id)))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn grid(id: &str, name: &str) -> String {
        serde_json::json!({"format":FORMAT,"version":1,"id":id,"name":name,"lines":[{"id":"l1","kind":"steps","values":"4, 8"}],
            "last":{"media":"image","cells":[{"key":"0","state":"done"},{"key":"1","state":"failed"}]}}).to_string()
    }
    #[test]
    fn saves_lists_reopens_and_deletes_atomically() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(save(dir.path(), &grid("g-1", "Steps test")).unwrap(), "g-1");
        save(dir.path(), &grid("g-1", "Steps test 2")).unwrap();
        std::fs::write(dir.path().join("bad.grid.json"), "{").unwrap();
        let l = list(dir.path());
        assert_eq!(l["grids"].as_array().unwrap().len(), 1);
        assert_eq!(l["grids"][0]["name"], "Steps test 2");
        assert_eq!(
            (
                l["grids"][0]["cells"].as_u64(),
                l["grids"][0]["done"].as_u64()
            ),
            (Some(2), Some(1))
        );
        assert_eq!(l["damaged"], 1);
        assert!(open(dir.path(), "g-1").unwrap().contains("Steps test 2"));
        assert!(!dir.path().join(".g-1.partial").exists());
        delete(dir.path(), "g-1").unwrap();
        assert_eq!(open(dir.path(), "g-1").unwrap_err(), "GRID_STORE_NOT_FOUND");
    }
    #[test]
    fn refuses_bad_ids_names_newer_versions_and_foreign_files() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(
            save(dir.path(), &grid("../x", "n")).unwrap_err(),
            "GRID_STORE_MALFORMED"
        );
        assert_eq!(
            save(dir.path(), &grid("ok", "")).unwrap_err(),
            "GRID_STORE_MALFORMED"
        );
        assert_eq!(open(dir.path(), "../etc").unwrap_err(), "GRID_STORE_ID");
        let newer = grid("ok", "n").replace("\"version\":1", "\"version\":2");
        assert_eq!(save(dir.path(), &newer).unwrap_err(), "GRID_STORE_NEWER");
        assert_eq!(
            save(dir.path(), "{\"format\":\"deas-movie\"}").unwrap_err(),
            "GRID_STORE_MALFORMED"
        );
        let many = serde_json::json!({"format":FORMAT,"version":1,"id":"ok","name":"n","lines":[1,2,3,4,5,6,7]}).to_string();
        assert_eq!(save(dir.path(), &many).unwrap_err(), "GRID_STORE_MALFORMED");
    }
}
