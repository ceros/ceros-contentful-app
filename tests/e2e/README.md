# End-to-end tests

Playwright tests for the Ceros Contentful app: install it, link an experience, and check
the stored embed code on a customer's page. They run in GitHub Actions on every pull
request (`.github/workflows/e2e-tests.yml`).

## How it works

No Contentful account is involved. `host/contentful-host.ts` stands in for the Contentful
web app. It frames the **built** app and answers the messages that the real App SDK sends:
entry fields, saves, the install hooks and the content management calls.

- App Action calls run the **built** Contentful Function. It gets only the parameters and
  the network hosts that `contentful-app-manifest.json` declares.
- A stored API key reaches the browser as a mask, as Contentful does for a Secret parameter.
- A call that the host does not know fails the test.

There are two Playwright projects:

| Project   | Ceros                     | Network and secrets              |
| --------- | ------------------------- | -------------------------------- |
| `stubbed` | `ceros/stub-ceros.ts`     | none; other requests are refused |
| `live`    | the Ceros dev environment | public pages only, no secret     |

`stubbed` covers the behaviour, including the failures. `live` compares the stubs with the
real Flex embed codes, and links and renders a real experience. It also runs each weekday, to
find a change in Ceros. The app only knows the production host names, so
`ceros/live-ceros.ts` sends those requests to the dev environment.

## What the tests do not cover

- Contentful itself. If Contentful changes how it talks to apps, these tests stay green.
- The upload of the app and its App Action to Contentful.
- The real Ceros REST API (the picker and Scrollable codes) and real Studio experiences. Only
  the stubs cover them, because they need an API key or a production account.

## Running

Use Node 22, the version that CI uses.

```bash
npm ci --ignore-scripts && npm run build   # in the repository root
cd tests/e2e
npm ci
npx playwright install chrome
npm test                                   # both projects
npm run test:stubbed
```

The tests use `build/`, so build again after a change to the app.

| Variable        | Default  | Purpose                               |
| --------------- | -------- | ------------------------------------- |
| `E2E_CEROS_ENV` | `latest` | The Ceros dev environment for `live`. |

## Known failures

Tests marked with `test.fail` describe bugs that are not fixed yet. When the fix lands they
report "expected to fail, but passed". Remove the marker then.
