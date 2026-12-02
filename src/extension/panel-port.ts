// The worker's end of the panel protocol. Only the extension's own panel page may connect: there is no external
// listener, and a port from anything else is closed at once.
import { OVERLAY_PORT_NAME, PANEL_PORT_NAME } from '@src/ui/protocol';
import type { PanelCommand, PanelEvent } from '@src/ui/protocol';
import type { PanelConnection, RunManager } from './run-manager';
import { observeCommand } from './analytics';

export function listenForPanels(manager: RunManager): void {
  const panelUrl = chrome.runtime.getURL('/sidepanel.html');
  chrome.runtime.onConnect.addListener(port => {
    const isSidePanel = port.name === PANEL_PORT_NAME;
    const isOverlay = port.name === OVERLAY_PORT_NAME;
    if (!isSidePanel && !isOverlay) return;
    const overlayTabId = isOverlay ? port.sender?.tab?.id : undefined;
    if (
      port.sender?.id !== chrome.runtime.id ||
      (isSidePanel && !port.sender?.url?.startsWith(panelUrl)) ||
      (isOverlay && overlayTabId === undefined)
    ) {
      port.disconnect();
      return;
    }
    let open = true;
    const connection: PanelConnection = {
      tabId: null,
      conversationId: null,
      sink: (event: PanelEvent) => {
        if (open) port.postMessage(event);
      },
    };
    manager.connections.add(connection);
    port.onDisconnect.addListener(() => {
      open = false;
      manager.connections.delete(connection);
      connection.unsubscribe?.();
    });
    const run = (command: PanelCommand) =>
      handle(manager, connection, command).catch(error => {
        console.error('[panel] command failed', command.type, error);
        connection.sink({
          type: 'error',
          message: error instanceof Error ? error.message : String(error),
          seq: 0,
          conversationId: connection.conversationId,
        });
      });
    // Commands are handled in order, so a send that follows a subscribe sees its result. An answer to a card is not
    // queued: a command can be waiting for that very card (sharing a tab another conversation holds), and the card
    // it answers is already open.
    let queue = Promise.resolve();
    port.onMessage.addListener((raw: PanelCommand) => {
      // Pin overlay commands strictly to the sender's own tab ID.
      const command: PanelCommand =
        overlayTabId !== undefined && 'tabId' in raw ? ({ ...raw, tabId: overlayTabId } as PanelCommand) : raw;
      observeCommand(command);
      if (command.type === 'answer') {
        void run(command);
        return;
      }
      queue = queue.then(() => run(command));
    });
  });
}

/** The voice count goes to analytics only; every other command to the run manager. */
async function handle(manager: RunManager, connection: PanelConnection, command: PanelCommand): Promise<void> {
  if (command.type === 'voice-used') return;
  return manager.handle(connection, command);
}
