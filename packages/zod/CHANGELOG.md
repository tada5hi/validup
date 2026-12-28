# Changelog

## [3.1.0](https://github.com/tada5hi/validup/compare/zod-v3.0.1...zod-v3.1.0) (2026-12-28)


### Features

* implement Standard Schema on Container and describe draft-07 ([#558](https://github.com/tada5hi/validup/issues/558)) ([8f03d3f](https://github.com/tada5hi/validup/commit/8f03d3f8ae7ce5f5a3facaf6dd69813acc014c59))
* value-free messages and message placeholders ([#561](https://github.com/tada5hi/validup/issues/561)) ([9be658e](https://github.com/tada5hi/validup/commit/9be658e64b2ff28e0c871bdb3e46e1bb388306aa))


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^3.1.0 to ^3.2.0

## [3.0.1](https://github.com/tada5hi/validup/compare/zod-v3.0.0...zod-v3.0.1) (2026-12-14)


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^3.0.0 to ^3.1.0

## [3.0.0](https://github.com/tada5hi/validup/compare/zod-v2.1.0...zod-v3.0.0) (2026-12-11)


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

## [2.1.0](https://github.com/tada5hi/validup/compare/zod-v2.0.3...zod-v2.1.0) (2026-11-29)


### Features

* **zod:** honor a validup issue code carried on a zod custom issue ([#526](https://github.com/tada5hi/validup/issues/526)) ([4f4fd6d](https://github.com/tada5hi/validup/commit/4f4fd6d1dbcbc5a16b5ece85d6cd5df9dc918b50)), closes [#525](https://github.com/tada5hi/validup/issues/525)

## [2.0.3](https://github.com/tada5hi/validup/compare/zod-v2.0.2...zod-v2.0.3) (2026-11-23)


### Bug Fixes

* **deps:** bump the minorandpatch group across 1 directory with 16 updates ([#518](https://github.com/tada5hi/validup/issues/518)) ([bb9c2b1](https://github.com/tada5hi/validup/commit/bb9c2b131606621e0e111105e56b3dbe9fa106ee))
* reject foreign error chains and let zod validators run under runSync ([#521](https://github.com/tada5hi/validup/issues/521)) ([00f2f97](https://github.com/tada5hi/validup/commit/00f2f970ac2728f0053b7921980f147bd76c4472))


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^2.0.1 to ^2.0.2

## [2.0.2](https://github.com/tada5hi/validup/compare/zod-v2.0.1...zod-v2.0.2) (2026-10-28)


### Bug Fixes

* **deps:** bump zod from 4.4.3 to 4.6.6 ([#495](https://github.com/tada5hi/validup/issues/495)) ([3e3487f](https://github.com/tada5hi/validup/commit/3e3487f9541ca60f78db9ee844755bb46476525a))

## [2.0.1](https://github.com/tada5hi/validup/compare/zod-v2.0.0...zod-v2.0.1) (2026-08-18)


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^2.0.0 to ^2.0.1

## [2.0.0](https://github.com/tada5hi/validup/compare/zod-v1.0.0...zod-v2.0.0) (2026-08-18)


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

## [1.0.0](https://github.com/tada5hi/validup/compare/zod-v0.3.3...zod-v1.0.0) (2026-07-31)


### Bug Fixes

* **deps:** bump pathtrace to ^2.2.3 to stop losing array values in output ([#442](https://github.com/tada5hi/validup/issues/442)) ([756571f](https://github.com/tada5hi/validup/commit/756571fafe32241e99393b17e2ffcd6bc9473686))
* **deps:** declare pathtrace directly in zod and validator-js ([42b3de1](https://github.com/tada5hi/validup/commit/42b3de164e17c1d44239387f52e077d0bd03328d))


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^0.5.1 to ^1.0.0

## [0.3.3](https://github.com/tada5hi/validup/compare/zod-v0.3.2...zod-v0.3.3) (2026-06-04)


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^0.5.0 to ^0.5.1

## [0.3.2](https://github.com/tada5hi/validup/compare/zod-v0.3.1...zod-v0.3.2) (2026-06-03)


### Bug Fixes

* **zod:** map invalid_value → ONE_OF_FAILED, recover REQUIRED from missing keys ([#398](https://github.com/tada5hi/validup/issues/398)) ([49df8fb](https://github.com/tada5hi/validup/commit/49df8fbdb6c091372a5d9b8c4576a28eee555e11))


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^0.4.1 to ^0.5.0

## [0.3.1](https://github.com/tada5hi/validup/compare/zod-v0.3.0...zod-v0.3.1) (2026-06-03)


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^0.4.0 to ^0.4.1

## [0.3.0](https://github.com/tada5hi/validup/compare/zod-v0.2.5...zod-v0.3.0) (2026-05-29)


### ⚠ BREAKING CHANGES

* every read/write of `issue.params`, every `defineIssueItem` / `defineIssueGroup` / `createValidupError` call that names the structured payload field, every adapter option labelled `params`, and every declaration-merging block on `IssueParamsByCode` must be updated to use `data`.
* every import of the symbols above must be updated. The names of the cache module files (`packages/validup/src/cache/`) are unchanged. PR #389 only just merged so the blast radius is expected to be small; pre-1.0 makes this acceptable churn.
* graduate validup ecosystem to 1.0 ([#380](https://github.com/tada5hi/validup/issues/380))

### Features

* graduate validup ecosystem to 1.0 ([#380](https://github.com/tada5hi/validup/issues/380)) ([bb15344](https://github.com/tada5hi/validup/commit/bb153443aebdaa4d260a28947d003e8cdd5de1fe))


### Bug Fixes

* oneOf grouping, mount validation, fallback issues, zod 3 drop, stability docs ([#375](https://github.com/tada5hi/validup/issues/375)) ([b4751a0](https://github.com/tada5hi/validup/commit/b4751a08840abd05f64cd7a7b439939cb5c7497a))


### Code Refactoring

* rename Issue.params → Issue.data ([0097c1a](https://github.com/tada5hi/validup/commit/0097c1aba5f142840e2b846e066564d3bcc55433))
* rename ValidationCache → ResultCache ([189e204](https://github.com/tada5hi/validup/commit/189e20438f6a0637ed0c971c2790500de55ccf4d))


### Dependencies

* The following workspace dependencies were updated
  * peerDependencies
    * validup bumped from ^0.3.0 to ^0.4.0

## [0.2.5](https://github.com/tada5hi/validup/compare/zod-v0.2.4...zod-v0.2.5) (2026-05-22)


### Features

* add VitePress docs site and relicense to Apache-2.0 ([6b8e601](https://github.com/tada5hi/validup/commit/6b8e6017cae573e1290c971b6e699b97461fd0eb))
* add zod & validator adapter + cleanup code base ([97311e0](https://github.com/tada5hi/validup/commit/97311e0217ae9b8e920506f26a0feedf057ad6d9))
* better and simpler type/interface naming ([3859f36](https://github.com/tada5hi/validup/commit/3859f3693e4b8fa64c47cb193ee2879b94a69dfb))
* change attribute error path type to string ([4df739b](https://github.com/tada5hi/validup/commit/4df739bd8d750cf9dce6384238305787a1a434f9))
* compile-time output typing (improvements plan item 11) ([#362](https://github.com/tada5hi/validup/issues/362)) ([fd6b610](https://github.com/tada5hi/validup/commit/fd6b61095fecfd9ec243d5dc7a462d29402a0efa))
* ship improvements plan items 4-10, 12-13 + ebec + Standard Schema ([#359](https://github.com/tada5hi/validup/issues/359)) ([d2f0c04](https://github.com/tada5hi/validup/commit/d2f0c042fe557ba192eb6d34ac6067f78c3bed67))
* simplify mounting and executing validators ([b68a92f](https://github.com/tada5hi/validup/commit/b68a92fec598cd43c646908a13a3fd0e44c8310e))
* simplify mounting child validators ([dcbc689](https://github.com/tada5hi/validup/commit/dcbc6898cd00450e490d80a499cd12993abe646c))


### Bug Fixes

* set path for zod errors ([7fe88f4](https://github.com/tada5hi/validup/commit/7fe88f49c51141a5a33463bd6d7ae0f373b2102e))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.2.2 to ^0.3.0

## [0.2.4](https://github.com/tada5hi/validup/compare/adapter-zod-v0.2.3...adapter-zod-v0.2.4) (2026-02-17)


### Features

* container safe-parse method ([#327](https://github.com/tada5hi/validup/issues/327)) ([c4f0a13](https://github.com/tada5hi/validup/commit/c4f0a13bec376242fe2c702a4e090267b93bbe41))


### Bug Fixes

* use ZodRawIssue instead of ZodCustomIssue ([8822210](https://github.com/tada5hi/validup/commit/8822210257448092bce48c2e39f31e6260ef3c1d))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.2.1 to ^0.2.2

## [0.2.3](https://github.com/tada5hi/validup/compare/adapter-zod-v0.2.2...adapter-zod-v0.2.3) (2026-02-16)


### Bug Fixes

* typing for building zod issues ([7f1b12a](https://github.com/tada5hi/validup/commit/7f1b12a10cc00eadcefc0dba79d54fe9072bc3a5))

## [0.2.2](https://github.com/tada5hi/validup/compare/adapter-zod-v0.2.1...adapter-zod-v0.2.2) (2026-02-16)


### Features

* transform validup error to zod issues ([ba77647](https://github.com/tada5hi/validup/commit/ba776470bd689c42d2a436feabc058a05a00516f))

## [0.2.1](https://github.com/tada5hi/validup/compare/adapter-zod-v0.2.0...adapter-zod-v0.2.1) (2026-02-10)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.2.0 to ^0.2.1

## [0.2.0](https://github.com/tada5hi/validup/compare/adapter-zod-v0.1.12...adapter-zod-v0.2.0) (2026-02-10)


### ⚠ BREAKING CHANGES

* API Changed

### Features

* issue mechanism & path refactoring ([#311](https://github.com/tada5hi/validup/issues/311)) ([7b26a1f](https://github.com/tada5hi/validup/commit/7b26a1f3465e47d680fbef2f29aba3b3cffe6c81))


### Bug Fixes

* group issues if child is container or more than one item ([85cc68a](https://github.com/tada5hi/validup/commit/85cc68ae382d9362b3180b1d94845fad4764984d))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.1.10 to ^0.2.0

## [0.1.12](https://github.com/tada5hi/validup/compare/adapter-zod-v0.1.11...adapter-zod-v0.1.12) (2025-12-08)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.1.9 to ^0.1.10

## [0.1.11](https://github.com/tada5hi/validup/compare/adapter-zod-v0.1.10...adapter-zod-v0.1.11) (2025-07-16)


### Bug Fixes

* error issue path access ([ea7e9a0](https://github.com/tada5hi/validup/commit/ea7e9a06b639defce4a1a5cac9131acfcbe18233))

## [0.1.10](https://github.com/tada5hi/validup/compare/adapter-zod-v0.1.9...adapter-zod-v0.1.10) (2025-07-16)


### Bug Fixes

* **deps:** bump zod to v4.0.0 ([01fe0be](https://github.com/tada5hi/validup/commit/01fe0be9d9686ca71c3809857e93db65e8a3a22a))

## [0.1.9](https://github.com/tada5hi/validup/compare/adapter-zod-v0.1.8...adapter-zod-v0.1.9) (2025-02-10)


### Bug Fixes

* use child error paths if parent mount path is empty ([8db0d3b](https://github.com/tada5hi/validup/commit/8db0d3b92fdf2587dd961236531eb0b6e20cea36))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.1.8 to ^0.1.9

## [0.1.8](https://github.com/tada5hi/validup/compare/adapter-zod-v0.1.7...adapter-zod-v0.1.8) (2024-11-06)


### Features

* add zod create fn support ([f19c0f0](https://github.com/tada5hi/validup/commit/f19c0f0da09f637c7921346dcf492d3a952b7822))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.1.7 to ^0.1.8

## [0.1.7](https://github.com/tada5hi/validup/compare/adapter-zod-v0.1.6...adapter-zod-v0.1.7) (2024-09-16)


### Bug Fixes

* pathing (path + pathAbsolute) for adapters ([ddb46fc](https://github.com/tada5hi/validup/commit/ddb46fcb931d42579744650bc46a4f968b175a46))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.1.6 to ^0.1.7

## [0.1.6](https://github.com/tada5hi/validup/compare/adapter-zod-v0.1.5...adapter-zod-v0.1.6) (2024-09-02)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.1.5 to ^0.1.6

## [0.1.5](https://github.com/tada5hi/validup/compare/adapter-zod-v0.1.4...adapter-zod-v0.1.5) (2024-08-17)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.1.4 to ^0.1.5

## [0.1.4](https://github.com/tada5hi/validup/compare/adapter-zod-v0.1.3...adapter-zod-v0.1.4) (2024-08-06)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.1.3 to ^0.1.4

## [0.1.3](https://github.com/tada5hi/validup/compare/adapter-zod-v0.1.2...adapter-zod-v0.1.3) (2024-07-28)


### Miscellaneous Chores

* **adapter-zod:** Synchronize main versions


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.1.2 to ^0.1.3

## [0.1.2](https://github.com/tada5hi/validup/compare/adapter-zod-v0.1.1...adapter-zod-v0.1.2) (2024-07-25)


### Miscellaneous Chores

* **adapter-zod:** Synchronize main versions


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.1.1 to ^0.1.2

## [0.1.1](https://github.com/tada5hi/validup/compare/adapter-zod-v0.1.0...adapter-zod-v0.1.1) (2024-07-24)


### Features

* introduce container oneOf and pathsToInclude option ([a4e9a10](https://github.com/tada5hi/validup/commit/a4e9a1045924a7946cd628d282099ec0b788b76f))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.1.0 to ^0.1.1

## 0.1.0 (2024-07-22)


### Bug Fixes

* append path from parent container ([c9c07f1](https://github.com/tada5hi/validup/commit/c9c07f1f003a68799e0ac874f7dd3f47e72af039))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * validup bumped from ^0.0.0 to ^0.1.0
