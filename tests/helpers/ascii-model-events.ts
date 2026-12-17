const ITEM_COMPLETED_EVENT = 'item.completed';

export interface CommandExecutionSpec {
  readonly command: string;
  readonly aggregatedOutput: string;
  readonly exitCode: number;
  readonly status: string;
}

export interface ModelEventOptions {
  readonly command?: string;
  readonly commandOutput?: string;
  readonly commandExitCode?: number;
  readonly commandStatus?: string;
  readonly additionalCommandExecutions?: readonly CommandExecutionSpec[];
  readonly additionalItems?: readonly Readonly<Record<string, unknown>>[];
  readonly additionalStartedItems?: readonly Readonly<Record<string, unknown>>[];
  readonly hook?: boolean;
}

function buildCommandExecutions(options: ModelEventOptions): readonly CommandExecutionSpec[] {
  const primary: readonly CommandExecutionSpec[] =
    options.command === undefined
      ? []
      : [
          {
            command: options.command,
            aggregatedOutput: options.commandOutput ?? '',
            exitCode: options.commandExitCode ?? 0,
            status: options.commandStatus ?? 'completed',
          },
        ];
  return [...primary, ...(options.additionalCommandExecutions ?? [])];
}

function toExecutionEvent(execution: CommandExecutionSpec): Record<string, unknown> {
  return {
    type: ITEM_COMPLETED_EVENT,
    item: {
      type: 'command_execution',
      command: execution.command,
      aggregated_output: execution.aggregatedOutput,
      exit_code: execution.exitCode,
      status: execution.status,
    },
  };
}

export function modelEvents(options: ModelEventOptions = {}): string {
  const records: unknown[] = [
    ...(options.hook === true ? [{ type: 'hook_started' }, { type: 'hook_completed' }] : []),
    ...(options.additionalStartedItems ?? []).map((item) => ({ type: 'item.started', item })),
    ...buildCommandExecutions(options).map(toExecutionEvent),
    ...(options.additionalItems ?? []).map((item) => ({ type: ITEM_COMPLETED_EVENT, item })),
    { type: ITEM_COMPLETED_EVENT, item: { type: 'agent_message', text: 'answer' } },
    { type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 2 } },
  ];
  return records.map((record) => JSON.stringify(record)).join('\n');
}
