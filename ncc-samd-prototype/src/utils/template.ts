export const TEMPLATE_VARIABLES = [
  '{{customerName}}',
  '{{accountNo}}',
  '{{overdueAmount}}',
  '{{outstanding}}',
  '{{dpd}}',
  '{{branchName}}',
  '{{rmName}}',
  '{{rmPhone}}',
  '{{dueDate}}',
];

export function renderTemplate(body: string, vars: Record<string, string | number>): string {
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, key: string) => (vars[key] !== undefined ? String(vars[key]) : `{{${key}}}`));
}
