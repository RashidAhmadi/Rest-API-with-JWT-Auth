# REST API With JWT Auth

Simple Express REST API with JWT authentication and local SQLite storage.

## Clone the repository
```bash
git clone https://github.com/YOUR_USERNAME/keeper-app.git
```
## Setup
### Navigate into the project folder:
```bash
cd REST API with JWT Auth
```
## Run

```bash
npm start
```

## Endpoints

- `POST /auth/register` - register a new user
- `POST /auth/login` - login and receive a JWT
- `GET /auth/me` - get the authenticated user's profile
- `GET /notes` - list notes for the user
- `POST /notes` - create a new note
- `GET /notes/:id` - get a note by id
- `PUT /notes/:id` - update a note
- `DELETE /notes/:id` - delete a note

## Auth

Send the JWT in the `Authorization` header:

```
Authorization: Bearer <token>
```

## Notes

- Uses `database.db` in the project root.
- The server creates the database and tables automatically on first start.
- Use `.env` to override `JWT_SECRET` and `PORT`.
