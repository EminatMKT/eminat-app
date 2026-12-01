# Complimentary release integration

Integrate existing feature head 3e8e285a8cfb6349fc4323f6f574546fdef42f01 with current main ca1eafc87a182182b98e5e01512189d9683d68b7 through a history-preserving merge commit. Main is not modified. The 35 main commits remain ancestors; existing feature work is retained rather than recreated.

Four overlapping files merge cleanly using the common base 4fcd1c82a96a8d080c83730da4fe374323800cb1: AGENTS.md, Tasks report route, English and Spanish locale files. Both feature and main locale changes are verified retained; current main production hard-prohibition section is byte-for-byte retained. All other feature changes reuse their existing Git blobs over the current main tree.

Prior checks at 3e8e285a were green, but do not certify this new combined input. Normal PR-triggered checks and eligible technical review are required before integration. No production workflow is edited or dispatched, no database migration is applied and no application is deployed.

Portal PR #1 now recovers the preserved actual complimentary frontend at 19444a172dcc10d4511daca6fa7a03466d8add4f. The previously verified portal f37ee508 image lacks that feature and remains preserved under its original identity. Existing real staging receipts retain their source-specific scope.

Production readiness still requires independently verified production backup/restore, compatible deployed schema through the authorized repository/maintainer process, applicable payment acceptance or a reviewed courtesy-only scope decision, qualified review and existing production protections. The user's current no-production-migration restriction is honored. Do not treat administrative task authorization as evidence that schema prerequisites or backup clearance already exist.
