// tests/helpers/workflow-fixture.ts - one valid workflow document for the workflow checks.
export const VALID_WORKFLOW = `on: push
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - run: echo ok
`;
