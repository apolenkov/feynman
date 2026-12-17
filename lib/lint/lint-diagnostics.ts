export interface Issue {
  readonly rule: string;
  readonly severity: 'error' | 'warn';
  readonly line: number;
  readonly column: number;
  readonly message: string;
  readonly suggestion?: string;
  readonly token?: string;
}

export interface ASTNode {
  readonly type: string;
  readonly content: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly indent: number;
}

export interface IssueSpec {
  readonly rule: string;
  readonly severity: 'error' | 'warn';
  readonly line: number;
  readonly column: number;
  readonly message: string;
  readonly suggestion?: string;
}

/**
 * Create an issue object from a diagnostic specification.
 */
export function issue(spec: IssueSpec): Issue {
  const { suggestion, ...base } = spec;
  return {
    ...base,
    ...(suggestion === undefined || suggestion.length === 0 ? {} : { suggestion }),
  };
}
