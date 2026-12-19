import { openProjectChanges } from './project-tools.ts';
import { createNativeBridge, type NativeHost } from './desktop-native.ts';
import { startDesktopActions } from './desktop-actions.ts';
import { resolve } from 'node:path';
import { assembleRuntime } from './runtime.ts';
import { createDaemon } from './daemon.ts';
import { connectDshTdaRuntime } from './dsh-bridge.ts';
import type { DshEventHost } from './dsh-bridge.ts';

/** Cordis-facing plugin surface deliberately stays structurally typed. */
interface DshCordisContext extends DshEventHost {
  get?(name: 'llm'): import('./desktop-model.ts').DesktopModel | undefined;
  reflect: { provide(name: string, value: unknown): () => void };
}
export interface DshTdaPluginConfig {
  /** Persistent workspace state directory. Defaults to TDA_WORKSPACE_DIR or ./.tda. */
  readonly dir?: string;
  /** Loopback dashboard port. Set 0 to choose an available port. Defaults to 7391. */
  readonly displayPort?: number;
  readonly desktopPort?: number;
  readonly tickIntervalMs?: number;
  readonly storage?: 'json' | 'sqlite';
  readonly session?: 'file' | 'dsh-compat';
}
interface PluginHandle {
  readonly runtime: Awaited<ReturnType<typeof assembleRuntime>>;
  readonly bridge: ReturnType<typeof connectDshTdaRuntime>;
  readonly dashboardUrl: string;
  readonly desktopPort?: number;
}
const plugin = {
  name: 'tda-harness',
  provide: 'tdaHarness',
  reusable: false,
  async apply(ctx: DshCordisContext, config: DshTdaPluginConfig = {}) {
    const dir = resolve(config.dir ?? process.env.TDA_WORKSPACE_DIR ?? '.tda');
    const port = config.displayPort ?? 7391;
    const runtime = await assembleRuntime({
      dir,
      storageBackend: config.storage ?? 'json',
      sessionBackend: config.session ?? 'file',
      executorEnabled: false,
      plannerEnabled: false,
      displayEnabled: true,
      displayPort: port,
    });
    const daemon = createDaemon({ runtime, tickIntervalMs: config.tickIntervalMs ?? 1_000 });
    let bridge: ReturnType<typeof connectDshTdaRuntime> | undefined;
    let actions: Awaited<ReturnType<typeof startDesktopActions>> | undefined;
    let native: ReturnType<typeof createNativeBridge> | undefined;
    let unprovide: (() => void) | undefined;
    const runs = () => actions?.runs();
    const changes = await openProjectChanges(runtime, dir, runs);
    try {
      bridge = connectDshTdaRuntime(ctx, runtime, { changes, runs });
      const endpoint = await runtime.display!.service.startServer({ port });
      if (port === 7391 || config.desktopPort !== undefined) {
        native = createNativeBridge(ctx as DshCordisContext & NativeHost);
        actions = await startDesktopActions(runtime, config.desktopPort ?? 7392, dir, () => ctx.get?.('llm'), native, changes).catch(() => {
          console.warn('[tda-harness] Desktop actions unavailable. Read-only mode.');
          return undefined;
        });
      }
      daemon.start();
      const handle: PluginHandle = { runtime, bridge, dashboardUrl: endpoint.url, ...(actions ? { desktopPort: actions.port } : {}) };
      unprovide = ctx.reflect.provide('tdaHarness', handle);
      console.log(`[tda-harness] workspace ${dir} · panorama ${endpoint.url}`);
    } catch (error) {
      await actions?.close();
      native?.dispose();
      await daemon.stop();
      await bridge?.dispose();
      await runtime.dispose();
      throw error;
    }
    let disposed = false;
    return async () => {
      if (disposed) return;
      disposed = true;
      await actions?.close();
      native?.dispose();
      await daemon.stop();
      await changes.drain();
      try {
        await bridge?.dispose();
        await runtime.verifyInvariants();
      } finally {
        unprovide?.();
        await runtime.dispose();
      }
      console.log(`[tda-harness] workspace stopped ${dir}`);
    };
  },
};
export default plugin;
