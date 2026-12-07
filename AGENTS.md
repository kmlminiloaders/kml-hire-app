# KML development instructions

KML Hire Manager is a live business system. Preserve customer records, issued document numbers, searches, active hire forms and established pricing unless the owner explicitly authorizes a change.

- Develop and test against synthetic data using the existing Worker and Playwright suites. Production checks may verify health and authorization without opening customer records or sending messages.
- Keep the production backup job, customer and condition photo collection, and real-customer signing gated until each is authorized. Never put secrets, customer identification, signatures, photos or live data exports in Git or chat.
- Keep database migrations additive, test recovery in isolation and obtain release approval before merging or deploying. Production cleanup requires separate approval of the exact candidate records and a recovery plan.
- Record whether work was investigated, implemented, tested, proposed in a pull request, merged, deployed and verified. Update the checklist and cite the exact checks and deployments.

Start with the [project audit](docs/PROJECT_STATUS.md), [business rules](docs/BUSINESS_RULES.md) and [test runbook](docs/TESTING.md).
