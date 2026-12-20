# Changelog

## 1.0.0 — First GitHub and npm publication

- Published to npm as `dsh-gpt-responses-compat@1.0.0` and to GitHub Releases.
- Preserves the JavaScript runtime from the supplied `dsh-gpt-responses-compat-1.0.0.tgz`.
- Adds `strict: false` only to function tools that do not already declare `strict`, within matching GPT HTTP Responses requests.
- Supports nested namespace tools and `additional_tools` input entries.
- Leaves Chat Completions, explicit strict settings, schemas, permissions, history and cache settings unchanged.
- Adds GitHub project metadata, an MIT license file, publication documentation and a newly written offline regression suite.

The supplied archive contained readable JavaScript, not compiled-only code. Its referenced test file was absent; the regression tests in this repository were written for this publication and are not recovered original tests.
