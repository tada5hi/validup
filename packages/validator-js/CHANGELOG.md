# Changelog

## [3.0.2](https://github.com/tada5hi/validup/compare/validator-js-v3.0.1...validator-js-v3.0.2) (2026-12-28)


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^3.1.0 to ^3.2.0

## [3.0.1](https://github.com/tada5hi/validup/compare/validator-js-v3.0.0...validator-js-v3.0.1) (2026-12-14)


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^3.0.0 to ^3.1.0

## [3.0.0](https://github.com/tada5hi/validup/compare/validator-js-v2.0.2...validator-js-v3.0.0) (2026-12-11)


### ⚠ BREAKING CHANGES

* invalid mount paths throw from mount(); flat output keys under a numeric child mount change spelling.
* rename ValidatorDescriptor to Validator and Validator to ValidatorFn ([#539](https://github.com/tada5hi/validup/issues/539))
* mount paths containing * or ** throw at mount(); use each() / eachValue().

### Features

* Container.describe(), each()/eachValue(), remove wildcard mount paths ([#538](https://github.com/tada5hi/validup/issues/538)) ([a49cd73](https://github.com/tada5hi/validup/commit/a49cd73290f96b293855b70773e94f14bc6e3b3e))
* deepen the container core and add a shared adapter kit ([#540](https://github.com/tada5hi/validup/issues/540)) ([eee9776](https://github.com/tada5hi/validup/commit/eee9776498160f9945a63bc22eb9d78f3c26cd49))


### Bug Fixes

* **deps:** bump the minorandpatch group across 1 directory with 13 updates ([#535](https://github.com/tada5hi/validup/issues/535)) ([443a593](https://github.com/tada5hi/validup/commit/443a593190015e384097e597a2f744799f1c0871))


### Code Refactoring

* rename ValidatorDescriptor to Validator and Validator to ValidatorFn ([#539](https://github.com/tada5hi/validup/issues/539)) ([ba5cf1c](https://github.com/tada5hi/validup/commit/ba5cf1c812c4a46f415ce6a8ba803dcbac780f63))


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^2.0.2 to ^3.0.0

## [2.0.2](https://github.com/tada5hi/validup/compare/validator-js-v2.0.1...validator-js-v2.0.2) (2026-11-23)


### Bug Fixes

* **deps:** bump the minorandpatch group across 1 directory with 16 updates ([#518](https://github.com/tada5hi/validup/issues/518)) ([bb9c2b1](https://github.com/tada5hi/validup/commit/bb9c2b131606621e0e111105e56b3dbe9fa106ee))
* reject foreign error chains and let zod validators run under runSync ([#521](https://github.com/tada5hi/validup/issues/521)) ([00f2f97](https://github.com/tada5hi/validup/commit/00f2f970ac2728f0053b7921980f147bd76c4472))


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^2.0.1 to ^2.0.2

## [2.0.1](https://github.com/tada5hi/validup/compare/validator-js-v2.0.0...validator-js-v2.0.1) (2026-08-18)


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^2.0.0 to ^2.0.1

## [2.0.0](https://github.com/tada5hi/validup/compare/validator-js-v1.0.0...validator-js-v2.0.0) (2026-08-18)


### ⚠ BREAKING CHANGES

* validup no longer re-exports the issue model. Import Issue, IssueCode, defineIssueItem and the rest from '@ebec/core'; augment '@ebec/core' rather than 'validup' for IssueDataByCode.

### Features

* consume the issue model from blemish ([#465](https://github.com/tada5hi/validup/issues/465)) ([94d462f](https://github.com/tada5hi/validup/commit/94d462f1596c4aeb44b83324746a9436babd449d))


### Code Refactoring

* source the issue model from @ebec/core ([#469](https://github.com/tada5hi/validup/issues/469)) ([977d4a1](https://github.com/tada5hi/validup/commit/977d4a17e75b2711c85bfc6b32fb42badbd8a423))


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^1.0.0 to ^2.0.0

## [1.0.0](https://github.com/tada5hi/validup/compare/validator-js-v0.2.3...validator-js-v1.0.0) (2026-07-31)


### Bug Fixes

* **deps:** bump pathtrace to ^2.2.3 to stop losing array values in output ([#442](https://github.com/tada5hi/validup/issues/442)) ([756571f](https://github.com/tada5hi/validup/commit/756571fafe32241e99393b17e2ffcd6bc9473686))
* **deps:** declare pathtrace directly in zod and validator-js ([42b3de1](https://github.com/tada5hi/validup/commit/42b3de164e17c1d44239387f52e077d0bd03328d))


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^0.5.1 to ^1.0.0

## [0.2.3](https://github.com/tada5hi/validup/compare/validator-js-v0.2.2...validator-js-v0.2.3) (2026-06-04)


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^0.5.0 to ^0.5.1

## [0.2.2](https://github.com/tada5hi/validup/compare/validator-js-v0.2.1...validator-js-v0.2.2) (2026-06-03)


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^0.4.1 to ^0.5.0

## [0.2.1](https://github.com/tada5hi/validup/compare/validator-js-v0.2.0...validator-js-v0.2.1) (2026-06-03)


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^0.4.0 to ^0.4.1

## [0.2.0](https://github.com/tada5hi/validup/compare/validator-js-v0.1.0...validator-js-v0.2.0) (2026-05-29)


### ⚠ BREAKING CHANGES

* every read/write of `issue.params`, every `defineIssueItem` / `defineIssueGroup` / `createValidupError` call that names the structured payload field, every adapter option labelled `params`, and every declaration-merging block on `IssueParamsByCode` must be updated to use `data`.

### Code Refactoring

* rename Issue.params → Issue.data ([0097c1a](https://github.com/tada5hi/validup/commit/0097c1aba5f142840e2b846e066564d3bcc55433))


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^0.3.0 to ^0.4.0
