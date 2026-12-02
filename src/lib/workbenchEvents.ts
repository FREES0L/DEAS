/** Fired after a job was admitted to the shared native Workbench session from outside Studio (TVE tab), so a mounted but idle Studio queue starts observing it. */
export const WORKBENCH_ADMITTED = 'deas:workbench-admitted';
export const announceWorkbenchAdmission = () => window.dispatchEvent(new Event(WORKBENCH_ADMITTED));
