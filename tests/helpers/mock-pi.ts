import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  SessionEntry,
  ToolInfo,
} from "@earendil-works/pi-coding-agent";
import piBearingsExtension, { type PiBearingsOptions } from "../../src/index.ts";

export interface EmittedBusEvent {
  channel: string;
  data: unknown;
}

export interface MockPiHarness {
  pi: ExtensionAPI;
  ctx: ExtensionCommandContext;
  handlers: Map<string, Array<(event: any, ctx: any) => Promise<any> | any>>;
  commands: Map<string, { description?: string; handler: (args: string, ctx: any) => Promise<void> }>;
  tools: Map<string, any>;
  statuses: Array<{ key: string; text: string | undefined }>;
  notifications: Array<{ message: string; type?: string }>;
  appendedEntries: Array<{ customType: string; data: unknown }>;
  emittedEvents: EmittedBusEvent[];
  terminalInputHandlers: Array<(data: string) => unknown>;
  entries: SessionEntry[];
  setBranchEntries: (next: SessionEntry[]) => void;
  setMode: (mode: ExtensionContext["mode"]) => void;
  setHasUI: (hasUI: boolean) => void;
  setEditorText: (text: string) => void;
  setModel: (model: ExtensionContext["model"]) => void;
  setSignal: (signal: AbortSignal | undefined) => void;
  setRegisteredTools: (next: ToolInfo[]) => void;
  setExecImpl: (
    fn: (cmd: string, args: string[], opts?: { timeout?: number }) => Promise<{
      stdout: string;
      stderr: string;
      code: number | null;
    }>,
  ) => void;
  emitBus: (channel: string, data: unknown) => void;
  fire: <T = unknown>(eventName: string, event: any) => Promise<T[]>;
  runCommand: (name: string, args: string) => Promise<void>;
  executeTool: (name: string, params: any) => Promise<any>;
  sendTerminalInput: (data: string) => unknown[];
}

export function createMockPiHarness(
  options: PiBearingsOptions & {
    mode?: ExtensionContext["mode"];
    hasUI?: boolean;
    sessionId?: string;
    cwd?: string;
    initialEntries?: SessionEntry[];
    model?: ExtensionContext["model"];
  } = {},
): MockPiHarness {
  const handlers = new Map<string, Array<(event: any, ctx: any) => Promise<any> | any>>();
  const busListeners = new Map<string, Array<(data: unknown) => void>>();
  const commands = new Map<string, { description?: string; handler: (args: string, ctx: any) => Promise<void> }>();
  const tools = new Map<string, any>();
  const statuses: Array<{ key: string; text: string | undefined }> = [];
  const notifications: Array<{ message: string; type?: string }> = [];
  const appendedEntries: Array<{ customType: string; data: unknown }> = [];
  const emittedEvents: EmittedBusEvent[] = [];
  const terminalInputHandlers: Array<(data: string) => unknown> = [];

  let entries: SessionEntry[] = options.initialEntries ? [...options.initialEntries] : [];
  let mode: ExtensionContext["mode"] = options.mode ?? "tui";
  let hasUI = options.hasUI ?? true;
  let editorText = "";
  let currentModel: ExtensionContext["model"] = options.model;
  let currentSignal: AbortSignal | undefined = undefined;
  let extraTools: ToolInfo[] = [];
  const sessionId = options.sessionId ?? "test-session-001";
  const cwd = options.cwd ?? "/tmp/pi-bearings-test";
  let entrySeq = 1;

  let execImpl: (
    cmd: string,
    args: string[],
    opts?: { timeout?: number },
  ) => Promise<{ stdout: string; stderr: string; code: number | null }> = async () => ({
    stdout: "",
    stderr: "",
    code: 1,
  });

  const ctx: ExtensionCommandContext = {
    get mode() {
      return mode;
    },
    get hasUI() {
      return hasUI;
    },
    cwd,
    get model() {
      return currentModel;
    },
    scopedModels: [],
    get signal() {
      return currentSignal;
    },
    isIdle: () => true,
    isProjectTrusted: () => true,
    abort: () => {},
    hasPendingMessages: () => false,
    shutdown: () => {},
    getContextUsage: () => undefined,
    compact: () => {},
    getSystemPrompt: () => "system",
    getSystemPromptOptions: () => ({} as never),
    waitForIdle: async () => {},
    newSession: async () => ({ cancelled: false }),
    fork: async () => ({ cancelled: false }),
    navigateTree: async () => ({ cancelled: false }),
    switchSession: async () => ({ cancelled: false }),
    reload: async () => {},
    modelRegistry: {} as never,
    sessionManager: {
      getCwd: () => cwd,
      getSessionDir: () => "/tmp",
      getSessionId: () => sessionId,
      getSessionFile: () => undefined,
      getLeafId: () => entries[entries.length - 1]?.id ?? null,
      getLeafEntry: () => entries[entries.length - 1],
      getEntry: (id: string) => entries.find((e) => e.id === id),
      getLabel: () => undefined,
      getBranch: () => entries,
      buildContextEntries: () => entries,
      buildSessionProjection: () => ({ entries: [], messages: [] }) as never,
      getHeader: () => null,
      getEntries: () => entries,
      getTree: () => [],
      getSessionName: () => undefined,
    },
    ui: {
      theme: {
        fg: (_color: string, text: string) => text,
      } as never,
      notify: (message: string, type?: "info" | "warning" | "error") => {
        notifications.push({ message, ...(type ? { type } : {}) });
      },
      setStatus: (key: string, text: string | undefined) => {
        statuses.push({ key, text });
      },
      getEditorText: () => editorText,
      onTerminalInput: (handler: (data: string) => unknown) => {
        terminalInputHandlers.push(handler);
        return () => {
          const idx = terminalInputHandlers.indexOf(handler);
          if (idx >= 0) terminalInputHandlers.splice(idx, 1);
        };
      },
    } as never,
  };

  const pi = {
    on(eventName: string, handler: (event: any, ctx: any) => Promise<any> | any) {
      const list = handlers.get(eventName) ?? [];
      list.push(handler);
      handlers.set(eventName, list);
      return () => {
        const cur = handlers.get(eventName) ?? [];
        const idx = cur.indexOf(handler);
        if (idx >= 0) cur.splice(idx, 1);
      };
    },
    registerCommand(name: string, opts: any) {
      commands.set(name, opts);
    },
    registerTool(tool: any) {
      tools.set(tool.name, tool);
    },
    getAllTools() {
      const registered = [...tools.values()].map((t) => ({
        name: t.name,
        description: t.description,
        parameters: t.parameters,
        exposure: t.exposure ?? "direct",
        annotations: t.annotations,
        sourceInfo: {} as never,
      }));
      return [...registered, ...extraTools] as ToolInfo[];
    },
    appendEntry(customType: string, data?: unknown) {
      appendedEntries.push({ customType, data });
      entries.push({
        type: "custom",
        id: `entry-${entrySeq++}`,
        parentId: entries[entries.length - 1]?.id ?? null,
        timestamp: new Date(options.now ? options.now() : Date.now()).toISOString(),
        customType,
        data,
      });
    },
    exec(cmd: string, args: string[], opts?: { timeout?: number }) {
      return execImpl(cmd, args, opts);
    },
    events: {
      emit(channel: string, data: unknown) {
        emittedEvents.push({ channel, data });
        const listeners = busListeners.get(channel) ?? [];
        for (const fn of listeners) fn(data);
      },
      on(channel: string, handler: (data: unknown) => void) {
        const list = busListeners.get(channel) ?? [];
        list.push(handler);
        busListeners.set(channel, list);
        return () => {
          const cur = busListeners.get(channel) ?? [];
          const idx = cur.indexOf(handler);
          if (idx >= 0) cur.splice(idx, 1);
        };
      },
    },
  } as unknown as ExtensionAPI;

  piBearingsExtension(pi, {
    agentDir: "/nonexistent-test-agent-dir",
    ...options,
  });

  return {
    pi,
    ctx,
    handlers,
    commands,
    tools,
    statuses,
    notifications,
    appendedEntries,
    emittedEvents,
    terminalInputHandlers,
    entries,
    setBranchEntries: (next) => {
      entries = next;
    },
    setMode: (next) => {
      mode = next;
    },
    setHasUI: (next) => {
      hasUI = next;
    },
    setEditorText: (next) => {
      editorText = next;
    },
    setModel: (next) => {
      currentModel = next;
    },
    setSignal: (next) => {
      currentSignal = next;
    },
    setRegisteredTools: (next) => {
      extraTools = next;
    },
    setExecImpl: (fn) => {
      execImpl = fn;
    },
    emitBus: (channel, data) => {
      const listeners = busListeners.get(channel) ?? [];
      for (const fn of listeners) fn(data);
    },
    fire: async <T = unknown>(eventName: string, event: any): Promise<T[]> => {
      const list = handlers.get(eventName) ?? [];
      const results: T[] = [];
      for (const fn of list) {
        results.push(await fn(event, ctx));
      }
      return results;
    },
    runCommand: async (name: string, args: string) => {
      const cmd = commands.get(name);
      if (!cmd) throw new Error(`Command ${name} not registered`);
      await cmd.handler(args, ctx);
    },
    executeTool: async (name: string, params: any) => {
      const tool = tools.get(name);
      if (!tool) throw new Error(`Tool ${name} not registered`);
      return tool.execute("call-test", params, currentSignal, undefined, ctx);
    },
    sendTerminalInput: (data: string) => {
      return terminalInputHandlers.map((fn) => fn(data));
    },
  };
}
