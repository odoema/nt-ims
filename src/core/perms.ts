/** Every permission the system knows. firestore.rules enforces the same names on the server. */
export const PERMISSIONS: { group: string; items: [key: string, label: string][] }[] = [
  { group: 'Materials and stock', items: [
    ['materials.view', 'View raw and packaging materials'],
    ['materials.edit', 'Add and edit materials'],
    ['stock.receive', 'Record goods arriving from suppliers'],
    ['materials.test', 'Test incoming materials and release them into stock'],
    ['stock.issue', 'Issue materials to production'],
    ['stock.adjust', 'Request stock counts and adjustments'],
    ['stock.approve', 'Approve and post adjustments'],
    ['ledger.view', 'View stock movement history'],
  ]},
  { group: 'Formulas and production', items: [
    ['formulas.view', 'View formulas'],
    ['formulas.edit', 'Create and change formulas'],
    ['production.view', 'View production'],
    ['production.edit', 'Plan production and record usage'],
    ['production.override', 'Start production when materials are short'],
    ['qc.approve', 'Inspect batches, approve or reject'],
  ]},
  { group: 'Finished products', items: [
    ['products.view', 'View finished stock'],
    ['products.edit', 'Add and edit products'],
    ['products.price', 'Change selling prices'],
  ]},
  { group: 'Purchasing', items: [
    ['purchases.view', 'View purchase orders'],
    ['purchases.edit', 'Create purchase orders'],
    ['purchases.approve', 'Approve purchase orders'],
    ['purchases.pay', 'Record supplier payments'],
    ['suppliers.view', 'View suppliers'],
    ['suppliers.edit', 'Add and edit suppliers'],
  ]},
  { group: 'Sales and dispatch', items: [
    ['customers.view', 'View customers'],
    ['customers.edit', 'Add and edit customers'],
    ['orders.view', 'View orders'],
    ['orders.edit', 'Create and cancel orders'],
    ['sales.quick', 'Record quick sales'],
    ['orders.discount', 'Give discounts'],
    ['payments.record', 'Record customer payments'],
    ['dispatch.view', 'View dispatches'],
    ['dispatch.edit', 'Prepare dispatches and update delivery'],
    ['dispatch.approve', 'Authorize goods leaving the store'],
  ]},
  { group: 'Management', items: [
    ['reports.view', 'View reports'],
    ['costs.view', 'See costs, stock value and profit'],
    ['audit.view', 'View the activity log'],
    ['settings.edit', 'Edit company details'],
    ['users.manage', 'Manage people and permissions'],
    ['backup.export', 'Export company data'],
  ]},
];
export const ALL_PERMS = PERMISSIONS.flatMap((g) => g.items.map((i) => i[0]));

export const ROLES: Record<string, { label: string; perms: string[] }> = {
  admin: { label: 'Administrator', perms: ALL_PERMS },
  storekeeper: { label: 'Storekeeper', perms: [
    'materials.view', 'materials.edit', 'stock.receive', 'stock.issue', 'stock.adjust', 'ledger.view', 'production.view',
    'products.view', 'purchases.view', 'purchases.edit', 'suppliers.view', 'suppliers.edit', 'customers.view',
    'orders.view', 'dispatch.view', 'dispatch.approve', 'reports.view'] },
  production: { label: 'Production Manager', perms: [
    'materials.view', 'formulas.view', 'production.view', 'production.edit', 'stock.issue', 'stock.adjust', 'ledger.view',
    'products.view', 'reports.view'] },
  qc: { label: 'Quality Control Officer', perms: ['materials.view', 'materials.test', 'purchases.view', 'production.view', 'qc.approve', 'products.view', 'reports.view'] },
  sales: { label: 'Sales Officer', perms: [
    'products.view', 'customers.view', 'customers.edit', 'orders.view', 'orders.edit', 'sales.quick', 'payments.record', 'dispatch.view', 'reports.view'] },
  dispatch: { label: 'Dispatch Officer', perms: [
    'products.view', 'customers.view', 'orders.view', 'dispatch.view', 'dispatch.edit', 'reports.view'] },
};
