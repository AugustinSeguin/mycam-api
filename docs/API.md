# Référence de l'API

Base : `https://api.mycam.cleanascode.fr`. Corps JSON. Session : cookie `mycam_session` (HttpOnly),
envoyé automatiquement par le navigateur (`credentials: "include"`).

## Erreurs

```json
{ "error": { "code": "CAMERA_OFFLINE", "message": "La caméra est hors ligne." } }
```

| Code                                     | HTTP | Signification                                    |
| ---------------------------------------- | ---- | ------------------------------------------------ |
| `VALIDATION_ERROR`                       | 400  | corps/paramètres invalides (`details` par champ) |
| `BAD_REQUEST`                            | 400  | JSON illisible ou corps > 10 ko                  |
| `INVALID_PAIRING_CODE`                   | 400  | code inconnu ou caméra déjà associée             |
| `WRONG_PASSWORD`                         | 400  | mot de passe actuel incorrect                    |
| `INVALID_CREDENTIALS`                    | 401  | email ou mot de passe incorrect                  |
| `UNAUTHENTICATED`                        | 401  | pas de session ou session expirée/révoquée       |
| `FORBIDDEN`                              | 403  | action réservée (propriétaire, administrateur)   |
| `NOT_FOUND`                              | 404  | ressource inexistante **ou non autorisée**       |
| `EMAIL_TAKEN`                            | 409  | email déjà utilisé                               |
| `TOO_MANY_REQUESTS` / `TOO_MANY_VIEWERS` | 429  | limitation                                       |
| `CAMERA_OFFLINE`                         | 503  | caméra non connectée                             |
| `PUSH_DISABLED`                          | 503  | notifications push non configurées (clés VAPID)  |
| `INTERNAL_ERROR`                         | 500  | erreur serveur (voir les logs)                   |

## Authentification

| Méthode | Route              | Corps                                          | Réponse                                                           |
| ------- | ------------------ | ---------------------------------------------- | ----------------------------------------------------------------- |
| POST    | `/auth/login`      | `{ email, password }`                          | `200 { user }` + cookie. Limité à 10 échecs / 15 min (IP + email) |
| POST    | `/auth/logout`     | —                                              | `204`, cookie effacé                                              |
| GET     | `/auth/me`         | —                                              | `200 { user }`                                                    |
| PUT     | `/auth/password`   | `{ currentPassword, newPassword }` (≥ 12 car.) | `204`, autres sessions révoquées                                  |
| POST    | `/auth/logout-all` | —                                              | `204`, toutes les sessions révoquées                              |

`user` : `{ id, email, firstname, lastname, role: "admin" | "user" }`.

## Notifications push (session requise)

| Méthode | Route                 | Corps                                  | Réponse                                                              |
| ------- | --------------------- | -------------------------------------- | -------------------------------------------------------------------- |
| GET     | `/push/public-key`    | —                                      | `200 { publicKey }` ; `503 PUSH_DISABLED` si les clés VAPID manquent |
| POST    | `/push/subscriptions` | `{ endpoint, keys: { p256dh, auth } }` | `201` ; 10 appareils max par compte (les plus anciens sont retirés)  |
| DELETE  | `/push/subscriptions` | `{ endpoint }`                         | `204`                                                                |

`endpoint` doit être une adresse `https` d'un service de notification connu (FCM, Mozilla, Apple, Windows),
sinon `400 VALIDATION_ERROR`. Contenu envoyé au téléphone : `{ title, body, url, tag }`.

## Caméras (session requise)

| Méthode | Route                        | Corps / requête                                  | Réponse                                             |
| ------- | ---------------------------- | ------------------------------------------------ | --------------------------------------------------- |
| GET     | `/cameras`                   | —                                                | `200 { cameras: Camera[] }`                         |
| POST    | `/cameras/pair`              | `{ pairingCode, name }`                          | `201 { camera }`. Limité à 10 / h                   |
| PATCH   | `/cameras/:id`               | `{ name?, alertsEnabled? }` (nom : propriétaire) | `200 { camera }`                                    |
| DELETE  | `/cameras/:id`               | —                                                | `204` (retire la caméra de **mon** compte)          |
| GET     | `/cameras/:id/notifications` | `?limit=50&before=<ISO>`                         | `200 { notifications }`                             |
| GET     | `/cameras/:id/live`          | —                                                | `200 multipart/x-mixed-replace` (MJPEG), 15 min max |

`Camera` : `{ id, name, role: "owner" | "viewer", alertsEnabled, lastSeenAt, online }`.

## Administration (rôle admin)

| Méthode | Route                    | Corps                                            | Réponse |
| ------- | ------------------------ | ------------------------------------------------ | ------- |
| POST    | `/admin/cameras/:id/ota` | `{ url, sha256 }` (url sous `FIRMWARE_BASE_URL`) | `202`   |

## Temps réel (Socket.IO, même origine, cookie de session)

Connexion refusée sans session (`connect_error: UNAUTHENTICATED`). Aucun évènement à émettre côté client.

| Évènement reçu  | Contenu                                                            |
| --------------- | ------------------------------------------------------------------ |
| `notification`  | `{ id, cameraId, cameraName, type: "motion", message, createdAt }` |
| `camera:status` | `{ cameraId, online }`                                             |

## Passerelle des caméras

Voir [PROTOCOLE_DEVICE.md](PROTOCOLE_DEVICE.md).
