import { ipcMain } from 'electron';
import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import { IPC } from '../../shared/types';
import { ACCESS_TOOLS, READ_MODES } from '../../shared/agentAccess';
import type { AccessRequest, AgentAccessView } from '../../shared/agentAccess';
import { config, saveConfig } from '../config';
import { agentWorkspaceDir, checkAgentPath, getAgentFileRoots } from '../flow/agent/agentSandbox';
import { isRemoteDrive } from '../flow/agent/localVolumes';
import { isNonLocal } from '../flow/agent/rootContainment';
import { showOpenDialogForWin } from './context';
import type { IpcContext } from './context';

export async function handleAgentAccess(ctx: Pick<IpcContext, 'getMainWin'>, request: AccessRequest): Promise<AgentAccessView> {
  const workspace = await agentWorkspaceDir(false);
  const view = (extra: Partial<AgentAccessView> = {}): AgentAccessView => ({
    workspace, settings: config.agentAccess, ...extra,
  });
  const failed = (): AgentAccessView => view({ issue: 'failed' });
  try {
    switch (request.action) {
      case 'get': return view();
      case 'mode':
        if (!READ_MODES.includes(request.mode)) return failed();
        saveConfig({ agentAccess: { ...config.agentAccess, mode: request.mode } });
        return view();
      case 'tool':
        if (!ACCESS_TOOLS.includes(request.tool) || typeof request.enabled !== 'boolean') return failed();
        saveConfig({ agentAccess: { ...config.agentAccess, [request.tool]: request.enabled } });
        return view();
      case 'remove': {
        const { list } = request;
        if (list !== 'allowed' && list !== 'blocked') return failed();
        const next = config.agentAccess[list].filter((dir) => dir !== request.path);
        saveConfig({ agentAccess: { ...config.agentAccess, [list]: next } });
        return view();
      }
      case 'check': case 'add': {
        const file = request.action === 'check' && request.kind === 'file';
        const result = await showOpenDialogForWin(ctx.getMainWin(), { properties: [file ? 'openFile' : 'openDirectory'] });
        const picked = result.filePaths[0];
        if (result.canceled || !picked) return view();
        if (!path.isAbsolute(picked) || isNonLocal(picked) || await isRemoteDrive(picked)) return view({ issue: 'nonlocal' });
        if (request.action === 'check') {
          const roots = await getAgentFileRoots(false);
          const read = await checkAgentPath(picked, roots, false, true);
          const write = await checkAgentPath(picked, roots, true, true);
          return view({ check: { path: picked, read: read.reason, write: write.reason } });
        }
        const { list } = request;
        if (list !== 'allowed' && list !== 'blocked') return failed();
        const dir = await fs.realpath(picked);
        if (isNonLocal(dir) || !(await fs.stat(dir)).isDirectory()) return view({ issue: 'nonlocal' });
        const previous = config.agentAccess[list];
        if (previous.some((item) => path.relative(item, dir) === '')) return view({ issue: 'duplicate' });
        saveConfig({ agentAccess: { ...config.agentAccess, [list]: [...previous, dir] } });
        return view();
      }
      default: return failed();
    }
  } catch {
    return failed();
  }
}

export function registerAgentAccess(ctx: IpcContext): void {
  ipcMain.handle(IPC.AGENT_ACCESS, (_event, request: AccessRequest) => handleAgentAccess(ctx, request));
}
