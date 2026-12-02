// The MCP servers the project's `.mcp.json` names (Settings > MCP), for the tool picker's Connected tools group. Read
// through the MCP tab's own channel, which lists summaries only and never starts a server. The picker draws at once
// without them and the group appears when the read answers.
import { useEffect, useState } from 'react';
import { readMcp } from '../../../features/projectSettings/mcpBridge';
import { serverChoices, type ServerChoice } from './agentToolCatalog';

export function useConnectedServers(projectPath: string): readonly ServerChoice[] {
  const [choices, setChoices] = useState<readonly ServerChoice[]>([]);
  useEffect(() => {
    let current = true;
    void readMcp(projectPath).then(
      (result) => {
        // A file that cannot be read offers no servers here; Settings > MCP is where its problem is shown and fixed.
        if (current && result.ok) {
          setChoices(serverChoices(result.value.servers.filter((item) => item.status === 'server').map((item) => item.name)));
        }
      },
      () => {
        // The same: an app without the MCP channels, or a failed read, leaves the group out rather than repeating the
        // MCP tab's error in a form that does not need the servers to work.
        if (current) {
          setChoices([]);
        }
      },
    );
    return () => {
      current = false;
    };
  }, [projectPath]);
  return choices;
}
