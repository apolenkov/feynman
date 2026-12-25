// Tells which mutation inside a loop touches only a value its own function created.
// eslint.config.ts uses it for the rule feynman/no-local-mutation.

import type { Rule, Scope } from 'eslint';

export function isFunctionNode(node: Rule.Node): boolean {
  return /^(?:ArrowFunctionExpression|FunctionDeclaration|FunctionExpression)$/.test(node.type);
}

export function readField(value: unknown, field: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, field) : undefined;
}

export function nodeType(node: unknown): string {
  return String(readField(node, 'type'));
}

const LOOP_REGION =
  /^(?:ForStatement|ForInStatement|ForOfStatement|WhileStatement|DoWhileStatement)$/;
const FUNCTION_BLOCK = /^(?:ArrowFunctionExpression|FunctionDeclaration|FunctionExpression)$/;

// A mutation belongs to a loop when a loop owns it: its header, its test or its body.
function insideLoop(node: Rule.Node): boolean {
  if (node.type === 'Program') return false;
  return LOOP_REGION.test(node.parent.type) || insideLoop(node.parent);
}

// The simple name a mutation acts on: `i` in `i++`, `rows` in `rows.push()`,
// `state` in `state.a = 1`. Anything without such a name stays reported.
function mutationRoot(node: unknown): string | undefined {
  const type = nodeType(node);
  if (type === 'Identifier') {
    const name = readField(node, 'name');
    return typeof name === 'string' ? name : undefined;
  }
  if (type === 'MemberExpression') return mutationRoot(readField(node, 'object'));
  if (type === 'ChainExpression' || type === 'TSNonNullExpression') {
    return mutationRoot(readField(node, 'expression'));
  }
  return undefined;
}

// The field path from each reported node kind down to what it mutates.
const MUTATION_TARGET_FIELDS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  VariableDeclarator: Object.freeze(['id']),
  AssignmentExpression: Object.freeze(['left']),
  UpdateExpression: Object.freeze(['argument']),
  UnaryExpression: Object.freeze(['argument']),
  CallExpression: Object.freeze(['callee', 'object']),
});

function mutationName(node: Rule.Node): string | undefined {
  const fields = MUTATION_TARGET_FIELDS[node.type];
  if (fields === undefined) return undefined;
  if (node.type === 'UnaryExpression' && node.operator !== 'delete') return undefined;
  return mutationRoot(fields.reduce<unknown>((value, field) => readField(value, field), node));
}

function lookupVariable(scope: Scope.Scope, name: string): Scope.Variable | undefined {
  const found = scope.set.get(name);
  if (found !== undefined) return found;
  return scope.upper === null ? undefined : lookupVariable(scope.upper, name);
}

// The function whose scope declares the binding; block and loop-head scopes
// belong to the function enclosing them, and module scope belongs to none.
function functionScopeOf(scope: Scope.Scope): Scope.Scope | null {
  const block = nodeType(scope.block);
  if (FUNCTION_BLOCK.test(block)) return scope;
  if (block === 'Program') return null;
  return scope.upper === null ? null : functionScopeOf(scope.upper);
}

// The function whose body holds the node, from its own innermost body outwards.
function enclosingFunctionNode(node: Rule.Node): Rule.Node | null {
  if (node.type === 'Program') return null;
  if (isFunctionNode(node)) return node;
  return enclosingFunctionNode(node.parent);
}

// The owner of a name is the function that declares it: a nested function or
// callback that mutates an outer binding reaches state its own body does not
// own. Module-level, imported, parameter and global bindings have no owner.
function declaredInSameFunction(node: Rule.Node, variable: Scope.Variable): boolean {
  const owner = functionScopeOf(variable.scope);
  return owner !== null && Object.is(owner.block, enclosingFunctionNode(node));
}

// Syntax around a value or a name that does not change what it stands for.
const WRAPPER = /^(?:ChainExpression|ParenthesizedExpression|TS\w+Expression)$/;
// The value shapes through which a function obtains a mutable object of its own.
const LITERAL_VALUE = /^(?:ArrayExpression|ObjectExpression)$/;
// Constructors that hand out a view over an existing buffer instead of fresh
// storage: only literal number arguments keep the value their own.
const BUFFER_VIEW =
  /^(?:ArrayBuffer|SharedArrayBuffer|DataView|Int(?:8|16|32)Array|Uint8ClampedArray|Uint(?:8|16|32)Array|BigInt64Array|BigUint64Array|Float(?:16|32|64)Array)$/;

function unwrapped(node: unknown): unknown {
  return WRAPPER.test(nodeType(node)) ? unwrapped(readField(node, 'expression')) : node;
}

function identifierText(node: unknown): string {
  return nodeType(node) === 'Identifier' ? String(readField(node, 'name')) : '';
}

function isBufferViewNew(value: unknown): boolean {
  return (
    nodeType(value) === 'NewExpression' &&
    BUFFER_VIEW.test(identifierText(readField(value, 'callee')))
  );
}

function hasOwnLiteralArgument(value: unknown): boolean {
  const args: unknown = readField(value, 'arguments');
  if (!Array.isArray(args)) return false;
  return args.every(
    (argument: unknown) =>
      nodeType(argument) === 'Literal' && typeof readField(argument, 'value') === 'number',
  );
}

// Whether an expression builds a value of its own: an array or object literal,
// or a `new` that allocates. `new Uint8Array(buffer)` writes through a caller's
// buffer and is not one; `new Uint8Array(10)` stays one.
function ownValueExpression(value: unknown): boolean {
  const candidate = unwrapped(value);
  const type = nodeType(candidate);
  if (type === 'NewExpression')
    return !isBufferViewNew(candidate) || hasOwnLiteralArgument(candidate);
  return LITERAL_VALUE.test(type);
}

// A `let` cursor can be pointed at a foreign value later (`rows = input`);
// from then on mutating it reaches that value, so the literal at the
// declaration no longer proves anything. A `const` binding has no writes.
function bindingStaysOwn(definition: Scope.Definition, variable: Scope.Variable): boolean {
  const kind = readField(readField(definition, 'parent'), 'kind');
  if (kind === 'const') return true;
  return !variable.references.some((reference) => {
    const write = readField(reference, 'writeExpr');
    return write !== undefined && write !== null && !ownValueExpression(write);
  });
}

// The binding holds a value of its own only when a plain name is bound to an
// own value and keeps it: destructuring picks parts of a foreign value out of
// a literal, and a later foreign assignment reaches a caller's object.
function createdOwnValue(definition: Scope.Definition, variable: Scope.Variable): boolean {
  const declarator = readField(definition, 'node');
  if (nodeType(readField(declarator, 'id')) !== 'Identifier') return false;
  return ownValueExpression(readField(declarator, 'init')) && bindingStaysOwn(definition, variable);
}

// Whether the write lands on the object the binding itself holds. `kept.push()`
// and `own[i] = 1` write that object; `box.input.push()` and `own[i].done = 1`
// write something reached through it, which may belong to a caller.
function writesObjectItself(node: Rule.Node): boolean {
  const fields = MUTATION_TARGET_FIELDS[node.type];
  if (fields === undefined || node.type === 'VariableDeclarator') return false;
  const target = fields.reduce<unknown>((value, field) => readField(value, field), node);
  if (node.type === 'CallExpression') return nodeType(unwrapped(target)) === 'Identifier';
  const receiver = readField(target, 'object');
  return receiver !== undefined && nodeType(unwrapped(receiver)) === 'Identifier';
}

// Whether the node rebinds the named variable itself: a `let` or `var`
// declaration, `total += x` or `i++`. Property writes and mutator calls reach
// through the binding to the object it points at, so that object must have
// been created by the function rather than received from a caller.
function rebindsOwnName(node: Rule.Node, definition: Scope.Definition): boolean {
  const kind = readField(readField(definition, 'parent'), 'kind');
  if (kind !== 'let' && kind !== 'var') return false;
  if (node.type === 'AssignmentExpression') return node.left.type === 'Identifier';
  if (node.type === 'UpdateExpression') return node.argument.type === 'Identifier';
  return node.type === 'VariableDeclarator';
}

// Inside a loop the rule accepts only state the function itself created:
// reassigning its own `let` or `var` binding (a cursor or counter) and writing
// straight into an object or array whose plain-name binding holds a literal or
// allocating `new` value the same function declared (an accumulator). A write
// through a field or an element, a destructured name and a buffer view over a
// caller's memory reach state someone else owns, as do a parameter, a loop
// element of a caller's collection, an alias of a caller's value, a binding
// rebound to a foreign value and a module-level binding; each stays reported
// until a reviewed entry names the owning function.
export function isLoopLocalMutation(context: Rule.RuleContext, node: Rule.Node): boolean {
  if (!insideLoop(node)) return false;
  const name = mutationName(node);
  const scope = context.sourceCode.getScope(node);
  const variable = name === undefined ? undefined : lookupVariable(scope, name);
  const definition = variable?.defs[0];
  if (definition?.type !== 'Variable' || variable === undefined) return false;
  if (!declaredInSameFunction(node, variable)) return false;
  return (
    rebindsOwnName(node, definition) ||
    (writesObjectItself(node) && createdOwnValue(definition, variable))
  );
}
