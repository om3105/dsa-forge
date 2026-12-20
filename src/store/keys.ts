/* Storage keys. Kept free of browser/Firebase imports so the migration in
   ./migration can be exercised with fake repositories in plain Node tests. */
export const KEYS = {
  settings: 'v1:settings',
  course: (c: string) => `v1:course:${c}`,
  code: (c: string, pid: string) => `v1:code:${c}:${pid}`,
  codePrefix: (c: string) => `v1:code:${c}:`,
};
