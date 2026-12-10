const TRAIL_KEY = 'ncc_lrs_v1_workflow_trail';
const WORKFLOW_FIELDS = new Set(['status', 'stage', 'deliveryStatus']);

type TrailMap = Record<string, string[]>;

function readTrails(): TrailMap {
  try {
    const raw = localStorage.getItem(TRAIL_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as TrailMap) : {};
  } catch {
    return {};
  }
}

function writeTrails(trails: TrailMap): void {
  try {
    localStorage.setItem(TRAIL_KEY, JSON.stringify(trails));
  } catch {
    /* quota or private mode – step-back still falls back to the workflow map */
  }
}

function trailKey(collection: string, id: string, field: string): string {
  return `${collection}:${id}:${field}`;
}

/** Remember the state a workflow field just left, so one step back can restore it later. */
export function noteWorkflowChange(collection: string, id: string, field: string, oldValue: unknown, action?: string): void {
  if (!WORKFLOW_FIELDS.has(field)) return;
  const trails = readTrails();
  const key = trailKey(collection, id, field);
  const stack = trails[key] ? [...trails[key]] : [];
  if (action === 'STEP_BACK') {
    if (stack.length) stack.pop();
  } else {
    const from = oldValue === undefined || oldValue === null ? '' : String(oldValue);
    if (from) stack.push(from);
    if (stack.length > 40) stack.splice(0, stack.length - 40);
  }
  trails[key] = stack;
  writeTrails(trails);
}

export function peekWorkflowPrevious(collection: string, id: string, field: string): string | undefined {
  const stack = readTrails()[trailKey(collection, id, field)];
  return stack?.length ? stack[stack.length - 1] : undefined;
}

export function clearWorkflowTrail(): void {
  try {
    localStorage.removeItem(TRAIL_KEY);
  } catch {
    /* ignore */
  }
}
