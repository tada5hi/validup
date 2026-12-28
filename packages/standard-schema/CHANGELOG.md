# Changelog

## [3.1.0](https://github.com/tada5hi/validup/compare/standard-schema-v3.0.1...standard-schema-v3.1.0) (2026-12-28)


### Features

* implement Standard Schema on Container and describe draft-07 ([#558](https://github.com/tada5hi/validup/issues/558)) ([8f03d3f](https://github.com/tada5hi/validup/commit/8f03d3f8ae7ce5f5a3facaf6dd69813acc014c59))


### Bug Fixes

* close the gaps of Container as a Standard Schema ([#562](https://github.com/tada5hi/validup/issues/562)) ([acee156](https://github.com/tada5hi/validup/commit/acee15654ace7f25f4b823e6aaad509868862f62))


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^3.1.0 to ^3.2.0

## [3.0.1](https://github.com/tada5hi/validup/compare/standard-schema-v3.0.0...standard-schema-v3.0.1) (2026-12-14)


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^3.0.0 to ^3.1.0

## [3.0.0](https://github.com/tada5hi/validup/compare/standard-schema-v2.0.3...standard-schema-v3.0.0) (2026-12-11)


### ⚠ BREAKING CHANGES

* invalid mount paths throw from mount(); flat output keys under a numeric child mount change spelling.
* rename ValidatorDescriptor to Validator and Validator to ValidatorFn ([#539](https://github.com/tada5hi/validup/issues/539))
* mount paths containing * or ** throw at mount(); use each() / eachValue().

### Features

* Container.describe(), each()/eachValue(), remove wildcard mount paths ([#538](https://github.com/tada5hi/validup/issues/538)) ([a49cd73](https://github.com/tada5hi/validup/commit/a49cd73290f96b293855b70773e94f14bc6e3b3e))
* deepen the container core and add a shared adapter kit ([#540](https://github.com/tada5hi/validup/issues/540)) ([eee9776](https://github.com/tada5hi/validup/commit/eee9776498160f9945a63bc22eb9d78f3c26cd49))


### Code Refactoring

* rename ValidatorDescriptor to Validator and Validator to ValidatorFn ([#539](https://github.com/tada5hi/validup/issues/539)) ([ba5cf1c](https://github.com/tada5hi/validup/commit/ba5cf1c812c4a46f415ce6a8ba803dcbac780f63))


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^2.0.2 to ^3.0.0

## [2.0.3](https://github.com/tada5hi/validup/compare/standard-schema-v2.0.2...standard-schema-v2.0.3) (2026-11-23)


### Bug Fixes

* **deps:** bump the minorandpatch group across 1 directory with 16 updates ([#518](https://github.com/tada5hi/validup/issues/518)) ([bb9c2b1](https://github.com/tada5hi/validup/commit/bb9c2b131606621e0e111105e56b3dbe9fa106ee))
* reject foreign error chains and let zod validators run under runSync ([#521](https://github.com/tada5hi/validup/issues/521)) ([00f2f97](https://github.com/tada5hi/validup/commit/00f2f970ac2728f0053b7921980f147bd76c4472))


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^2.0.1 to ^2.0.2

## [2.0.2](https://github.com/tada5hi/validup/compare/standard-schema-v2.0.1...standard-schema-v2.0.2) (2026-10-28)


### Bug Fixes

* **deps:** bump zod from 4.4.3 to 4.6.6 ([#495](https://github.com/tada5hi/validup/issues/495)) ([3e3487f](https://github.com/tada5hi/validup/commit/3e3487f9541ca60f78db9ee844755bb46476525a))

## [2.0.1](https://github.com/tada5hi/validup/compare/standard-schema-v2.0.0...standard-schema-v2.0.1) (2026-08-18)


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^2.0.0 to ^2.0.1

## [2.0.0](https://github.com/tada5hi/validup/compare/standard-schema-v1.0.0...standard-schema-v2.0.0) (2026-08-18)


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

## [1.0.0](https://github.com/tada5hi/validup/compare/standard-schema-v0.2.3...standard-schema-v1.0.0) (2026-07-31)


### Miscellaneous Chores

* **standard-schema:** typecheck specs, and release at 1.0.0 ([#454](https://github.com/tada5hi/validup/issues/454)) ([919d59c](https://github.com/tada5hi/validup/commit/919d59c2647a839b94b648bacf4b00781d12156b))


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^0.5.1 to ^1.0.0

## [0.2.3](https://github.com/tada5hi/validup/compare/standard-schema-v0.2.2...standard-schema-v0.2.3) (2026-06-04)


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^0.5.0 to ^0.5.1

## [0.2.2](https://github.com/tada5hi/validup/compare/standard-schema-v0.2.1...standard-schema-v0.2.2) (2026-06-03)


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^0.4.1 to ^0.5.0

## [0.2.1](https://github.com/tada5hi/validup/compare/standard-schema-v0.2.0...standard-schema-v0.2.1) (2026-06-03)


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^0.4.0 to ^0.4.1

## [0.2.0](https://github.com/tada5hi/validup/compare/standard-schema-v0.1.1...standard-schema-v0.2.0) (2026-05-29)


### ⚠ BREAKING CHANGES

* every import of the symbols above must be updated. The names of the cache module files (`packages/validup/src/cache/`) are unchanged. PR #389 only just merged so the blast radius is expected to be small; pre-1.0 makes this acceptable churn.
* graduate validup ecosystem to 1.0 ([#380](https://github.com/tada5hi/validup/issues/380))

### Features

* graduate validup ecosystem to 1.0 ([#380](https://github.com/tada5hi/validup/issues/380)) ([bb15344](https://github.com/tada5hi/validup/commit/bb153443aebdaa4d260a28947d003e8cdd5de1fe))


### Bug Fixes

* oneOf grouping, mount validation, fallback issues, zod 3 drop, stability docs ([#375](https://github.com/tada5hi/validup/issues/375)) ([b4751a0](https://github.com/tada5hi/validup/commit/b4751a08840abd05f64cd7a7b439939cb5c7497a))


### Code Refactoring

* rename ValidationCache → ResultCache ([189e204](https://github.com/tada5hi/validup/commit/189e20438f6a0637ed0c971c2790500de55ccf4d))


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^0.3.0 to ^0.4.0

## [0.1.1](https://github.com/tada5hi/validup/compare/standard-schema-v0.1.0...standard-schema-v0.1.1) (2026-05-22)


### Features

* add VitePress docs site and relicense to Apache-2.0 ([6b8e601](https://github.com/tada5hi/validup/commit/6b8e6017cae573e1290c971b6e699b97461fd0eb))
* compile-time output typing (improvements plan item 11) ([#362](https://github.com/tada5hi/validup/issues/362)) ([fd6b610](https://github.com/tada5hi/validup/commit/fd6b61095fecfd9ec243d5dc7a462d29402a0efa))
* ship improvements plan items 4-10, 12-13 + ebec + Standard Schema ([#359](https://github.com/tada5hi/validup/issues/359)) ([d2f0c04](https://github.com/tada5hi/validup/commit/d2f0c042fe557ba192eb6d34ac6067f78c3bed67))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.2.2 to ^0.3.0
