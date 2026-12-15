const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const walletRoot = path.resolve(__dirname, '../rex-wallet');
const appFile = path.join(walletRoot, 'src/app/RexSignerApp.js');
const mobileAvailable = fs.existsSync(appFile);
const mobileTest = (name, work) => test(name, { skip: !mobileAvailable }, work);
let callbacks;

function appCallbacks() {
  if (callbacks) return callbacks;
  const parser = require(path.join(walletRoot, 'node_modules/@babel/parser'));
  const source = fs.readFileSync(appFile, 'utf8');
  const ast = parser.parse(source, { sourceType: 'module', plugins: ['jsx'] });
  callbacks = {};
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'FunctionDeclaration' && node.id?.name === 'requestDirectActionAuth') {
      callbacks.actionAuth = source.slice(node.start, node.end);
    }
    if (node.type === 'CallExpression' && node.callee?.object?.name === 'AppState' && node.callee?.property?.name === 'addEventListener') {
      callbacks.lifecycle = source.slice(node.arguments[1].start, node.arguments[1].end);
    }
    if (node.type === 'CallExpression' && node.callee?.name === 'useEffect' && node.arguments[0]) {
      const body = source.slice(node.arguments[0].start, node.arguments[0].end);
      if (body.includes('startupLockEnforcedRef.current = true')) callbacks.startupLock = body;
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  }
  visit(ast);
  return callbacks;
}

function lifecycleHarness(unlocked = true, awaitingConfirmation = false) {
  const state = { unlocked, active: true, refreshes: 0, cancelled: [], cleared: 0 };
  const refresh = async () => { state.refreshes += 1; };
  const context = {
    appStateRef: { current: 'active' },
    setIsAppActive: (value) => { state.active = value; },
    biometricAuthInFlightRef: { current: false },
    nativeSystemUiInFlightRef: { current: false },
    initialBiometricAttemptedRef: { current: true },
    appLockEnabled: true,
    setIsAppUnlocked: (value) => { state.unlocked = value; },
    lockPromptVisible: awaitingConfirmation,
    resolveAuthPromise: (value) => state.cancelled.push(value),
    clearAuthFlowState: () => { state.cleared += 1; },
    setLockPromptVisible: () => {},
    sessionToken: 'paired-session', apiRoot: 'https://coinrex.test',
    refreshSignerSessionStatus: refresh, refreshSignerState: refresh,
    refreshApprovalRequests: refresh, connectSignerRealtime: refresh,
    scheduleSignerRealtimeReconnect: () => {},
  };
  return { state, context, transition: vm.runInNewContext('(' + appCallbacks().lifecycle + ')', context) };
}

mobileTest('app switching preserves an unlocked wallet and still refreshes the paired session', () => {
  const { state, context, transition } = lifecycleHarness();
  transition('inactive'); transition('background'); transition('active');
  assert.equal(state.unlocked, true);
  assert.equal(context.initialBiometricAttemptedRef.current, true);
  assert.equal(state.active, true);
  assert.equal(state.refreshes, 4);
});

mobileTest('app switching cannot unlock an already locked wallet', () => {
  const { state, transition } = lifecycleHarness(false);
  transition('background'); transition('active');
  assert.equal(state.unlocked, false);
});

mobileTest('leaving during an explicit confirmation still cancels that pending authentication', () => {
  const { state, transition } = lifecycleHarness(true, true);
  transition('inactive');
  assert.deepEqual(state.cancelled, [false]);
  assert.equal(state.cleared, 1);
  assert.equal(state.unlocked, true);
});

mobileTest('cold start continues to enforce the saved app lock once', () => {
  let unlocked = true;
  const context = {
    bootHoldExpired: true, appLockLoaded: true, appLockEnabled: true,
    startupLockEnforcedRef: { current: false }, initialBiometricAttemptedRef: { current: true },
    setIsAppUnlocked: (value) => { unlocked = value; },
  };
  const startup = vm.runInNewContext('(' + appCallbacks().startupLock + ')', context);
  startup();
  assert.equal(unlocked, false);
  assert.equal(context.startupLockEnforcedRef.current, true);
  unlocked = true;
  startup();
  assert.equal(unlocked, true);
});

mobileTest('explicit send and approval authentication still prompts and rejects failed biometrics', async () => {
  for (const accepted of [true, false]) {
    const reasons = [];
    const actionAuth = vm.runInNewContext('(' + appCallbacks().actionAuth + ')', {
      appLockEnabled: true, appLockConfig: {},
      loadBiometricCapability: async () => true,
      authenticateWithBiometrics: async (reason) => { reasons.push(reason); return accepted; },
    });
    assert.equal(await actionAuth('Confirm wallet action'), accepted);
    assert.deepEqual(reasons, ['Confirm wallet action']);
  }
});
