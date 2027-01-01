import { SERVER_NAME } from '@anybrowser/protocol/constants';
import { launchCommand } from '../launch.ts';

export const claudeCodeCommand = `claude mcp add ${SERVER_NAME} -- ${launchCommand}`;
