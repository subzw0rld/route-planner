# Route Planner

name: Route Planner
description: A Route planning application that also doubles up as a Digital Travel journal.

## Tech Stack:
### Frontend
- Next.js
- Typescript
- Shadcn Component library
- Tailwind CSS

### Mobile
- React Native
- Typescript

### API
Fastify

### Database
Postgres
Redis to serve as cached information.

### ORM
Prisma

### Development Approach
- TDD/BDD with minimum 90% code coverage. Save code coverage in folder called `coverage`.
- Proceed with UI planning post confirmation. ***DO NOT ASSUME***.
- Create a Implementation plan every time before proceeding.
- After implementation, run the application in a browser, refresh the affected page, exercise the changed flow, and check for visible and console errors before reporting completion.
- If a production build runs while the development server is active, restart the development server before browser verification so generated assets are served consistently.
