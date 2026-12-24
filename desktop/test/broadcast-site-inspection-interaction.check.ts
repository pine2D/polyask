import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import webpack from 'webpack';

test('production root inspection refuses closed sites and waits for explicit manual reselection', async () => {
  const output = mkdtempSync(join(tmpdir(), 'polyask-root-inspection-'));
  await new Promise<void>((resolve, reject) => {
    const compiler = webpack({mode:'development', context:join(__dirname,'..'), devtool:false,
      entry:join(__dirname,'ui/broadcast-inspection-fixture.tsx'), output:{path:output,filename:'bundle.js'},
      resolve:{extensions:['.tsx','.ts','.js']}, module:{rules:[
        {test:/\.tsx?$/,exclude:/node_modules/,use:[{loader:'ts-loader',options:{transpileOnly:true}}]},
        {test:/\.css$/,use:['style-loader','css-loader']}
      ]}});
    compiler.run((error, stats) => compiler.close(() => error || stats?.hasErrors()
      ? reject(error || Error(stats?.toString({all:false,errors:true}))) : resolve()));
  });
  writeFileSync(join(output,'index.html'), '<!doctype html><meta charset="utf-8"><div id="root"></div><script src="bundle.js"></script>');
  const binary = require('electron') as string, args = [join(__dirname,'ui/broadcast-inspection-runtime.cjs'),output];
  console.log(`Root inspection evidence: ${output}`);
  const { runOwnedNative } = require('../scripts/lib/owned-native-process.mjs');
  const headless = process.platform === 'linux';
  await runOwnedNative({ command: headless ? 'xvfb-run' : binary,
    args: headless ? ['-a', '-s', '-screen 0 1920x1200x24', binary, ...args] : args,
    cwd: join(__dirname, '..'), output, timeout: 45000,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '', WAYLAND_DISPLAY: '', WAYLAND_SOCKET: '',
      ...(headless ? { DBUS_SESSION_BUS_ADDRESS: `unix:path=${join(output, 'no-session-bus')}` } : {}) },
    cleanupPaths: () => [join(output, 'profile')] });
  assert.deepEqual(JSON.parse(readFileSync(join(output,'report.json'),'utf8')),
    {ok:true,nativeInput:true,closedSiteBlocked:true,mainRejectionVisible:true,simulatedDriveRace:true,manualReselectionFocused:true,sends:1});
});
