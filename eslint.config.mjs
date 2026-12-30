// The application uses ordered classic scripts with shared globals, not modules.
const shared = [
  'taskCenterPage', 'centerTabs', 'ticketAction', 'feeEvents', 'agentMonthChange', 'businessReportPage', 'renderHomeTrend', 'ticketsPage',
  'ticketLink', 'ticketDevice', 'ticketLabels', 'printBill', 'salesPage','saleCards','saleOrders','saleDeliveryAmount','checkoutFields','bindCheckout','billSelect','billMethods','billDialog','openBillForm','billEntry','billKinds', 'billingPage', 'bindBatchPay', 'customerBill', 'customerLifecycle', 'ticketBilling', 'customerLink', 'feePath', 'feeMoneyField', 'feeCents', 'Blob', 'feeMoney', 'feeDetailLink',
  'billDay','feeBookTabs','feeStatuses', 'reportFields', 'bindFeeItems', 'feeItemSheet', 'bindDeduction', 'reportPayload',
  '$', 'esc', 'icon', 'state', 'pageViews', 'renderVersion', 'canOpen', 'stamp', 'localTime',
  'notify', 'api', 'field', 'check', 'options', 'select', 'metrics', 'shell',
  'loginPage', 'reservationRow', 'openingParams', 'receiptPanel', 'openingPage',
  'FormState', 'FrontendMock', 'FrontendPickers', 'servicePages',
  'canInbound', 'occurredText', 'inboundMissing', 'localInboundTime', 'bindStockSummary',
  'inboundParameters', 'inboundReceipt', 'inboundImpact', 'inboundPage', 'pendingPage',
  'movementTypes', 'hasPermission', 'movementLink', 'outboundEntry', 'movementParameters',
  'basisLabel', 'reservationDetails', 'movementReceipt', 'movementTimeFields', 'bindMovementTime', 'showMovementBoundary',
  'pickupDialog', 'reservationHeader', 'reservationProducts', 'reservationLedger',
  'movementPage', 'reservationsPage', 'ledgerPage', 'warehouseCandidates',
  'stockAlerts','bindStockHealth','stockTabs','stockCountPage','stockReportTabs','inventoryResults', 'inventoryPage', 'correctionNames', 'documentNames',
  'correctionParameters', 'correctionReceipt', 'correctionPage', 'reconciliationPage',
  'coverageNames', 'statisticsPage', 'catalogPage', 'customersPage',
  'isMockMode', 'homePage', 'serviceDraftPage', 'serviceSearchPage',
  'workFeesPage','workFeePage','technicianAccountsPage','knowledgePage','openManualPreview','repairAssistantPage','photoBase64',
  'serviceAgentPage','serviceTaskPage','serviceTaskPath','serviceTaskHref','archiveKinds','archiveCustomerFields','archiveCustomerChoice','customerLabel','customerWarning','customerCandidates','serviceContactTitle','serviceContactLine','serviceHistoryLink','serviceRecordFacts','serviceReviewLink',
  'serviceDetailPage', 'repairPage', 'settingsPage', 'customerPage',
  'sourceMaterial','bindSourcePhoto','sourcesPage','sourcePage','sourceDraftReviewPage','archiveSearchPage','ticketAddressResults','archiveHistoryPage','renderArchiveControls','agentHomePage','agentTaskPage','agentTaskRows','bindAgentDeletes','agentSettingsPage','ServiceMockStore', 'servicePendingItems', 'resetServiceMock', 'loadCatalog', 'render',
];
const browser = [
  'DOMMatrix', 'Option',
  'window', 'document', 'location', 'navigator', 'history', 'fetch', 'Headers',
  'Request', 'Response', 'FormData', 'URL', 'URLSearchParams', 'AbortController',
  'MutationObserver', 'ResizeObserver', 'FileReader', 'Event', 'CustomEvent', 'HTMLElement', 'HTMLSelectElement',
  'HTMLInputElement', 'Node', 'NodeFilter', 'crypto', 'localStorage', 'sessionStorage',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask',
  'requestAnimationFrame', 'cancelAnimationFrame', 'console', 'structuredClone',
  'getComputedStyle', 'confirm', 'alert', 'module',
];
const rules = {
  'no-undef': 'error',
  'no-redeclare': ['error', { builtinGlobals: false }],
  'no-dupe-args': 'error',
  'no-dupe-keys': 'error',
  'no-duplicate-case': 'error',
  'no-unreachable': 'error',
  'no-unsafe-finally': 'error',
  'valid-typeof': 'error',
  'constructor-super': 'error',
  'no-constant-condition': ['error', { checkLoops: false }],
  'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_|^('+shared.join('|')+')$' }],
};
export default [
  { ignores: ['prototypes/**', 'dist/**', 'node_modules/**'] },
  {
    files: ['app/web/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest', sourceType: 'script',
      globals: Object.fromEntries([...shared, ...browser].map(name => [name, 'readonly'])),
    },
    rules,
  },
  {
    files: ['scripts/frontend-*.mjs', 'eslint.config.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { process: 'readonly', console: 'readonly', URL: 'readonly' } },
    rules,
  },
];
