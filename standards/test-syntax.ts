// Test syntax selectors for no-restricted-syntax in *.test.ts.
const TEST_NAME_PATTERN = "/^(test|it|describe|suite)$/";
const TEST_MODIFIER_MESSAGE =
  "Do not use only or todo on tests; keep the test running or remove it.";
const TEST_OPTION_MESSAGE =
  "Do not pass only, skip or todo options to node:test calls; keep the test running or remove it.";
const TEST_CONDITIONAL_MESSAGE =
  "Do not register tests inside if or a ternary; use a loop or a visible t.skip() with a reason.";
const TEST_SKIP_MESSAGE =
  "Use skip only inside an if, on the test context parameter, with a non-empty string reason.";
const TEST_SKIP_CONDITION_MESSAGE =
  "Do not call skip under a constant condition such as if (true).";
const TEST_SKIP_REASON_MESSAGE = "Pass a non-empty string reason to skip.";
const TEST_OPTION_PROPERTY =
  "Property:matches([key.name=/^(only|skip|todo)$/], [key.value=/^(only|skip|todo)$/]):not([value.type='Literal'][value.value=false])";
const MEMBER_CALL = "CallExpression[callee.type='MemberExpression']";
const TEST_IDENTIFIER_CALL = `CallExpression[callee.type='Identifier'][callee.name=${TEST_NAME_PATTERN}]`;
const TEST_MEMBER_CALL = `${MEMBER_CALL}[callee.computed=false][callee.object.name='t'][callee.property.name=${TEST_NAME_PATTERN}]`;
const SKIP_CALL = `${MEMBER_CALL}[callee.computed=false][callee.property.name='skip']`;
const SKIP_COMPUTED_CALL = `${MEMBER_CALL}[callee.computed=true][callee.property.value='skip']`;
const SKIP_REASON_OK =
  "[arguments.0.type='Literal'][arguments.0.raw=/^['\"]/][arguments.0.value=/\\S/]";
// What the ready rules of eslint-node-test and sonarjs leave open: empty suites, calls without a
// function when options are passed, and expect() on literals from packages sonarjs does not know.
const TEST_EMPTY_MESSAGE = "Do not register an empty test or suite; give it a body that checks.";
const TEST_LITERAL_EXPECT_MESSAGE = "Do not compare two literals; assert what the code returns.";
const TEST_CALL = `:matches(${TEST_IDENTIFIER_CALL}, ${TEST_MEMBER_CALL})`;
const TITLE = "[arguments.0.type=/Literal$/]";
const EMPTY_TEST_SELECTORS = [
  `${TEST_CALL}[arguments.length=0]`,
  `${TEST_CALL}[arguments.length=1]${TITLE}`,
  `${TEST_CALL}[arguments.length=1][arguments.0.type='ObjectExpression']`,
  `${TEST_CALL}[arguments.length=2][arguments.0.type='Identifier'][arguments.1.type='ObjectExpression']`,
  `${TEST_CALL}[arguments.length=2]${TITLE}[arguments.1.type='ObjectExpression']`,
  `${TEST_CALL} > :function > BlockStatement.body[body.length=0]`,
];
export const testSyntaxRules = [
  ...EMPTY_TEST_SELECTORS.map((selector) => ({ selector, message: TEST_EMPTY_MESSAGE })),
  {
    selector:
      "CallExpression[callee.property.name=/^(toBe|toEqual|toStrictEqual)$/]" +
      "[callee.object.callee.name='expect'][callee.object.arguments.0.type='Literal']" +
      "[arguments.0.type='Literal']",
    message: TEST_LITERAL_EXPECT_MESSAGE,
  },
  {
    selector:
      `${MEMBER_CALL}[callee.computed=false][callee.object.type='Identifier']` +
      "[callee.property.name=/^(only|todo)$/]",
    message: TEST_MODIFIER_MESSAGE,
  },
  {
    selector:
      `${MEMBER_CALL}[callee.computed=true][callee.object.type='Identifier']` +
      "[callee.property.value=/^(only|todo)$/]",
    message: TEST_MODIFIER_MESSAGE,
  },
  {
    selector:
      "CallExpression:matches(" +
      `[callee.type='Identifier'][callee.name=${TEST_NAME_PATTERN}], ` +
      `${TEST_MEMBER_CALL})` +
      ":matches([arguments.0.type='ObjectExpression'], [arguments.1.type='ObjectExpression'])" +
      " > ObjectExpression > " +
      TEST_OPTION_PROPERTY,
    message: TEST_OPTION_MESSAGE,
  },
  {
    selector: `IfStatement ${TEST_IDENTIFIER_CALL}`,
    message: TEST_CONDITIONAL_MESSAGE,
  },
  {
    selector: `ConditionalExpression ${TEST_IDENTIFIER_CALL}`,
    message: TEST_CONDITIONAL_MESSAGE,
  },
  {
    selector: `IfStatement ${TEST_MEMBER_CALL}`,
    message: TEST_CONDITIONAL_MESSAGE,
  },
  {
    selector: `ConditionalExpression ${TEST_MEMBER_CALL}`,
    message: TEST_CONDITIONAL_MESSAGE,
  },
  {
    selector: `${SKIP_CALL}:not(IfStatement *)`,
    message: TEST_SKIP_MESSAGE,
  },
  {
    selector: `${SKIP_CALL}[callee.object.name=${TEST_NAME_PATTERN}]`,
    message: TEST_SKIP_MESSAGE,
  },
  {
    selector: `${SKIP_CALL}:not([callee.object.type='Identifier'])`,
    message: TEST_SKIP_MESSAGE,
  },
  {
    selector: SKIP_COMPUTED_CALL,
    message: TEST_SKIP_MESSAGE,
  },
  {
    selector: `IfStatement[test.type='Literal'] ${SKIP_CALL}`,
    message: TEST_SKIP_CONDITION_MESSAGE,
  },
  {
    selector: `${SKIP_CALL}:not(${SKIP_REASON_OK})`,
    message: TEST_SKIP_REASON_MESSAGE,
  },
];
