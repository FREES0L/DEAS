//! Grid wizard export (PLAN UX-22 Grid Generator): one fresh folder `<Output>/grids/<name>[-n]/` holding copies of the
//! finished cell files under `cells/`, the offline HTML viewer, the manifest and the labelled grid pictures. Sources
//! are read only (copied, never moved) and must be regular files inside the Output folder or the owned environment;
//! nothing in an existing folder is ever overwritten. It submits no job and grants no file access beyond the copy.
use serde::Deserialize;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

pub const MAX_FILES: usize = 1024;
const MAX_TEXT: usize = 16 * 1024 * 1024;
const MAX_PICTURE: usize = 128 * 1024 * 1024;
const MAX_PICTURES: usize = 64;
const MAX_SOURCE: u64 = 4 * 1024 * 1024 * 1024;
const CELL_EXT: [&str; 9] = [
    "png", "jpg", "jpeg", "webp", "gif", "mp4", "webm", "mov", "mkv",
];
const TEXT_EXT: [&str; 2] = ["html", "json"];
const PNG: &[u8] = b"\x89PNG\r\n\x1a\n";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GridFile {
    pub source: String,
    pub target: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GridText {
    pub target: String,
    pub content: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GridPicture {
    pub target: String,
    pub bytes: Vec<u8>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GridExportRequest {
    pub name: String,
    pub files: Vec<GridFile>,
    pub texts: Vec<GridText>,
    pub pictures: Vec<GridPicture>,
}

/// Folder-name stem: letters, digits, `.`, `_`, `-`; everything else becomes `-`; never empty, at most 60 characters.
pub fn clean_name(name: &str) -> String {
    let mut out: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '-'
            }
        })
        .collect();
    out = out
        .trim_matches(|c| c == '-' || c == '.')
        .chars()
        .take(60)
        .collect();
    if out.is_empty() {
        "grid".into()
    } else {
        out
    }
}

/// `name.ext` or `cells/name.ext` with a plain file name and one of the allowed extensions.
fn target_ok(target: &str, extensions: &[&str], cells: bool) -> bool {
    let (dir, file) = match target.split_once('/') {
        Some((d, f)) => (Some(d), f),
        None => (None, target),
    };
    if dir.is_some_and(|d| d != "cells") || (dir.is_some() && !cells) || file.contains('/') {
        return false;
    }
    let Some((stem, ext)) = file.rsplit_once('.') else {
        return false;
    };
    (1..=120).contains(&file.len())
        && !stem.is_empty()
        && !stem.starts_with('.')
        && stem
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        && extensions.contains(&ext.to_ascii_lowercase().as_str())
}

/// Checks the whole request before anything is written; returns the canonical source paths in file order.
pub fn check(req: &GridExportRequest, allowed: &[PathBuf]) -> Result<Vec<PathBuf>, String> {
    if req.files.len() > MAX_FILES || req.pictures.len() > MAX_PICTURES || req.texts.len() > 8 {
        return Err("GRID_EXPORT_LIMIT".into());
    }
    if req.files.is_empty() {
        return Err("GRID_EXPORT_EMPTY".into());
    }
    let mut seen = std::collections::HashSet::new();
    let unique =
        |t: &str, seen: &mut std::collections::HashSet<String>| seen.insert(t.to_ascii_lowercase());
    for f in &req.files {
        if !target_ok(&f.target, &CELL_EXT, true) || !unique(&f.target, &mut seen) {
            return Err("GRID_EXPORT_TARGET".into());
        }
    }
    for t in &req.texts {
        if !target_ok(&t.target, &TEXT_EXT, false)
            || !unique(&t.target, &mut seen)
            || t.content.len() > MAX_TEXT
        {
            return Err("GRID_EXPORT_TARGET".into());
        }
    }
    for p in &req.pictures {
        if !target_ok(&p.target, &["png"], false)
            || !unique(&p.target, &mut seen)
            || p.bytes.len() > MAX_PICTURE
            || !p.bytes.starts_with(PNG)
        {
            return Err("GRID_EXPORT_PICTURE".into());
        }
    }
    let roots: Vec<PathBuf> = allowed
        .iter()
        .filter_map(|r| fs::canonicalize(r).ok())
        .collect();
    req.files
        .iter()
        .map(|f| {
            let source = Path::new(&f.source);
            if !source.is_absolute() {
                return Err("GRID_EXPORT_SOURCE".into());
            }
            let real = fs::canonicalize(source).map_err(|_| "GRID_EXPORT_SOURCE".to_string())?;
            let meta = fs::metadata(&real).map_err(|_| "GRID_EXPORT_SOURCE".to_string())?;
            if !meta.is_file()
                || meta.len() > MAX_SOURCE
                || !roots.iter().any(|r| real.starts_with(r))
            {
                return Err("GRID_EXPORT_SOURCE".into());
            }
            let ext = real
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if !CELL_EXT.contains(&ext.as_str()) {
                return Err("GRID_EXPORT_SOURCE".into());
            }
            Ok(real)
        })
        .collect()
}

/// A folder that did not exist before: `name`, then `name-2` … `name-999`.
fn fresh_folder(parent: &Path, name: &str) -> Result<PathBuf, String> {
    fs::create_dir_all(parent).map_err(|_| "GRID_EXPORT_WRITE".to_string())?;
    for n in 1..1000 {
        let dir = parent.join(if n == 1 {
            name.to_string()
        } else {
            format!("{name}-{n}")
        });
        match fs::create_dir(&dir) {
            Ok(()) => return Ok(dir),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => return Err("GRID_EXPORT_WRITE".into()),
        }
    }
    Err("GRID_EXPORT_WRITE".into())
}

fn write_new(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|_| "GRID_EXPORT_WRITE".to_string())?;
    file.write_all(bytes)
        .map_err(|_| "GRID_EXPORT_WRITE".to_string())
}

/// Writes the export into a fresh folder under `output/grids`; a failure removes that folder again.
pub fn export(
    req: &GridExportRequest,
    output: &Path,
    allowed: &[PathBuf],
) -> Result<PathBuf, String> {
    let sources = check(req, allowed)?;
    let dir = fresh_folder(&output.join("grids"), &clean_name(&req.name))?;
    let written = (|| {
        fs::create_dir(dir.join("cells")).map_err(|_| "GRID_EXPORT_WRITE".to_string())?;
        for (f, source) in req.files.iter().zip(&sources) {
            let target = dir.join(&f.target);
            let mut input = fs::File::open(source).map_err(|_| "GRID_EXPORT_SOURCE".to_string())?;
            let mut out = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&target)
                .map_err(|_| "GRID_EXPORT_WRITE".to_string())?;
            std::io::copy(&mut input, &mut out).map_err(|_| "GRID_EXPORT_WRITE".to_string())?;
        }
        for p in &req.pictures {
            write_new(&dir.join(&p.target), &p.bytes)?;
        }
        for t in &req.texts {
            write_new(&dir.join(&t.target), t.content.as_bytes())?;
        }
        Ok::<(), String>(())
    })();
    if let Err(e) = written {
        let _ = fs::remove_dir_all(&dir);
        return Err(e);
    }
    Ok(dir)
}

#[tauri::command]
pub async fn native_grid_export(
    request: GridExportRequest,
    engine: tauri::State<'_, crate::install::Engine>,
) -> Result<String, String> {
    let output = crate::media::star::output_root(&engine)?;
    let environment = engine
        .approved_plan()
        .map(|plan| PathBuf::from(&plan.request.storage_path));
    let allowed: Vec<PathBuf> = std::iter::once(output.clone()).chain(environment).collect();
    let files = request.files.len();
    let result = tauri::async_runtime::spawn_blocking(move || export(&request, &output, &allowed))
        .await
        .map_err(|_| "GRID_EXPORT_WRITE".to_string())
        .and_then(|r| r);
    crate::logs::push(
        crate::logs::Source::Deas,
        &match &result {
            Ok(_) => format!("INFO: Grid wizard operation=export completed files={files}"),
            Err(code) => format!("ERROR: Grid wizard operation=export failed code={code}"),
        },
    );
    result.and_then(|p| {
        p.to_str()
            .map(str::to_owned)
            .ok_or_else(|| "GRID_EXPORT_WRITE".into())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn req(files: Vec<(String, &str)>) -> GridExportRequest {
        GridExportRequest {
            name: "My grid: steps/cfg".into(),
            files: files
                .into_iter()
                .map(|(s, t)| GridFile {
                    source: s,
                    target: t.into(),
                })
                .collect(),
            texts: vec![GridText {
                target: "index.html".into(),
                content: "<html></html>".into(),
            }],
            pictures: vec![GridPicture {
                target: "grid-1.png".into(),
                bytes: [PNG, b"rest"].concat(),
            }],
        }
    }

    #[test]
    fn exports_into_a_fresh_folder_and_never_overwrites() {
        let out = tempfile::tempdir().unwrap();
        let cell = out.path().join("job/a_00001_.png");
        fs::create_dir_all(cell.parent().unwrap()).unwrap();
        fs::write(&cell, b"pixels").unwrap();
        let allowed = vec![out.path().to_path_buf()];
        let r = req(vec![(cell.to_string_lossy().into(), "cells/c0-0.png")]);
        let a = export(&r, out.path(), &allowed).unwrap();
        let b = export(&r, out.path(), &allowed).unwrap();
        assert_eq!(a.file_name().unwrap(), "My-grid--steps-cfg");
        assert_eq!(b.file_name().unwrap(), "My-grid--steps-cfg-2");
        assert_eq!(fs::read(a.join("cells/c0-0.png")).unwrap(), b"pixels");
        assert!(a.join("index.html").is_file() && a.join("grid-1.png").is_file());
        assert_eq!(
            fs::read(&cell).unwrap(),
            b"pixels",
            "the source is copied, not moved"
        );
    }

    #[test]
    fn refuses_sources_outside_the_allowed_roots_bad_targets_and_non_png_pictures() {
        let out = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        let foreign = elsewhere.path().join("x.png");
        fs::write(&foreign, b"x").unwrap();
        let inside = out.path().join("y.png");
        fs::write(&inside, b"y").unwrap();
        let allowed = vec![out.path().to_path_buf()];
        let check_one = |source: &Path, target: &str| {
            check(
                &req(vec![(source.to_string_lossy().into(), target)]),
                &allowed,
            )
        };
        assert_eq!(
            check_one(&foreign, "cells/c0.png").unwrap_err(),
            "GRID_EXPORT_SOURCE"
        );
        assert_eq!(
            check_one(Path::new("y.png"), "cells/c0.png").unwrap_err(),
            "GRID_EXPORT_SOURCE"
        );
        for bad in [
            "../c0.png",
            "cells/../c0.png",
            "other/c0.png",
            "cells/.hidden.png",
            "cells/c0.exe",
            "cells/a/b.png",
        ] {
            assert_eq!(
                check_one(&inside, bad).unwrap_err(),
                "GRID_EXPORT_TARGET",
                "{bad}"
            );
        }
        assert!(check_one(&inside, "cells/c0-1.png").is_ok());
        let mut r = req(vec![(inside.to_string_lossy().into(), "cells/c0.png")]);
        r.pictures[0].bytes = b"not a png".to_vec();
        assert_eq!(check(&r, &allowed).unwrap_err(), "GRID_EXPORT_PICTURE");
        let dup = req(vec![
            (inside.to_string_lossy().into(), "cells/c0.png"),
            (inside.to_string_lossy().into(), "cells/C0.png"),
        ]);
        assert_eq!(check(&dup, &allowed).unwrap_err(), "GRID_EXPORT_TARGET");
    }

    #[test]
    fn a_failed_write_reports_a_fixed_code_and_leaves_no_folder_behind() {
        let out = tempfile::tempdir().unwrap();
        let cell = out.path().join("a.png");
        fs::write(&cell, b"a").unwrap();
        // `grids` is a file here, so the export folder cannot be created.
        fs::write(out.path().join("grids"), b"in the way").unwrap();
        let r = req(vec![(cell.to_string_lossy().into(), "cells/c0.png")]);
        assert_eq!(
            export(&r, out.path(), &[out.path().to_path_buf()]).unwrap_err(),
            "GRID_EXPORT_WRITE"
        );
        assert!(out.path().join("grids").is_file());
        assert_eq!(clean_name("..//"), "grid");
        assert_eq!(
            check(&req(vec![]), &[out.path().to_path_buf()]).unwrap_err(),
            "GRID_EXPORT_EMPTY"
        );
    }
}
