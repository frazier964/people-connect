# People Connect

A responsive people-discovery app built with React, Vite, Tailwind CSS, and Firebase. Public browsing reads only the `publicProfiles` collection; private account details live in owner-only `users` documents. There is no seeded or mock community data.

## Local setup

1. Create a Firebase project and register a Web app.
2. Enable **Email/Password** in Authentication, create a Cloud Firestore database, and enable Firebase Storage.
3. Copy `.env.example` to `.env.local` and add the Firebase Web app configuration values.
4. Deploy the Firestore and Storage rules and the required Firestore indexes from the `backend` directory:

   ```sh
   cd backend
   firebase deploy --project people-connect-dee79 --only firestore:rules,firestore:indexes,storage
   cd ..
   ```

5. Install dependencies and start Vite:

   ```sh
   npm install
   npm run dev
   ```

Firebase's web configuration is public client configuration, not an authorization boundary. Keep access control in the deployed Firebase rules. Configure Firebase Authentication email templates and your authorized domains before launch.

## Features

- Public profile discovery with search, location/interest filters, availability filtering, newest-first ordering, and cursor pagination.
- Email/password registration and login, verification email, password reset, and persistent Firebase Auth sessions.
- Private account dashboard with profile editing, profile photo upload, profile completion, visibility and contact-sharing controls.
- Connection requests with accept, reject, cancel, reconnect after a declined/canceled request, connection removal, and real-time notifications.
- Account deletion with reauthentication and removal of profile, request, connection, and avatar data.

## Data and privacy model

- `users/{uid}`: account and profile fields readable/writable only by that signed-in user.
- `publicProfiles/{uid}`: an allowlisted, discovery-safe projection. Public reads are allowed only while `isPublic` is true. Phone and schedule fields are included only when their corresponding profile settings are enabled.
- `connectionRequests/{senderId_recipientId}`: private to the sender and recipient; only the recipient can accept/reject and only the sender can cancel.
- `connections/{sortedParticipantIds}`: readable/removable by either participant; creation is tied by rules to an accepted request.
- `notifications/{notificationId}`: readable by the recipient and created only alongside a matching request or acceptance.
- `profilePictures/{uid}/avatar`: each signed-in user can write only their own image, limited to image content types and 5 MB.

The Firebase CLI configuration, rules, and indexes are in `backend/`. Deploy them from that directory. The browser Firebase initializer (`src/firebase/firebase.js`) and `.env.local` remain at the repository root/frontend boundary because Vite needs them to connect to Firebase. Firestore records and uploaded images live in Firebase Cloud, not in this repository. Do not launch publicly before verifying rules against your Firebase project and configuring production Authentication domains.

## Commands

- `npm run dev` — local development server
- `npm run build` — production build
- `npm run lint` — Oxlint
- `npm run preview` — preview the production build
