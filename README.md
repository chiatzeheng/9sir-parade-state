# 🎖️ Parade State Bot & Dashboard

A Telegram bot + web dashboard for managing and generating daily parade state reports for an SAF army company.

---

## Prerequisites

- **Node.js 18+** — install from [nodejs.org](https://nodejs.org)
- **Telegram Bot** — create via [@BotFather](https://t.me/BotFather)
- **Firebase project** — create at [console.firebase.google.com](https://console.firebase.google.com)

---

## Setup

### 1. Clone and install

```bash
cd tele
npm install
```

### 2. Create your Telegram bot

1. Open Telegram → message **@BotFather** → `/newbot`
2. Follow prompts, copy the bot token

### 3. Set up Firebase

1. Go to [Firebase Console](https://console.firebase.google.com) → **Create Project**
2. Enable **Cloud Firestore** (Start in test mode for development)
3. Go to **Project Settings → Service Accounts → Generate new private key**
4. Save the downloaded JSON file as `firebase-service-account.json` in this directory

> ⚠️ Never commit `firebase-service-account.json` to git!

### 4. Configure environment

```bash
cp .env.example .env
```

Edit `.env`:

```env
BOT_TOKEN=your_telegram_bot_token_here

# To get your Telegram user ID, message @userinfobot on Telegram
COMMANDER_IDS=123456789

FIREBASE_SERVICE_ACCOUNT_PATH=./firebase-service-account.json
FIREBASE_PROJECT_ID=your-firebase-project-id

PORT=3000
API_SECRET=change_this_to_a_random_string
```

### 5. Add `.gitignore` entries

```bash
echo "firebase-service-account.json" >> .gitignore
echo ".env" >> .gitignore
echo "node_modules/" >> .gitignore
```

---

## Running

```bash
# Development (auto-restart on changes)
npm run dev

# Production
npm start
```

The dashboard opens at **http://localhost:3000**

---

## Usage

### Web Dashboard

| Page | Purpose |
|---|---|
| **Home** | Overview of today's attendance |
| **Daily State** | Edit each soldier's status for the day |
| **Preview** | View and copy the formatted parade state text |
| **Personnel** | Add/edit soldiers, manage medical profiles |
| **Pending** | Approve or reject trooper self-reports |
| **Exercise Setup** | Create and manage exercises/camps |

#### First-time setup flow:
1. Go to **Exercise Setup** → Create new exercise (unit name, dates, ops requirement)
2. Click **Activate** on the exercise
3. Go to **Personnel** → Add all your soldiers
4. Start managing daily states!

### Telegram Bot

#### Commander commands:
| Command | Description |
|---|---|
| `/start` | Show command menu |
| `/status` | Today's attendance summary |
| `/pending` | Review and approve trooper self-reports |
| `/preview` | Generate parade state preview |
| `/submit` | Lock and output final parade state |

#### Trooper commands (via DM):
| Command | Description |
|---|---|
| `/start` | Register your Telegram account (first time only) |
| `/ma` | Report a Medical Appointment |
| `/sick` | Report sick outside camp (RSO) |
| `/mystatus` | Check your own status for today |

#### Linking trooper Telegram accounts:
1. Trooper DMs the bot with `/start`
2. Commander goes to **Personnel** → **Link Accounts** button
3. Match each Telegram username to the correct soldier record

---

## Firestore Collections

| Collection | Description |
|---|---|
| `exercises` | Exercise/camp configurations |
| `personnel` | Soldier records |
| `medicalProfiles` | Medical excuses/profiles per soldier |
| `dailyState` | Daily state metadata (attachments, lock status) |
| `statuses` | Per-person status per day |
| `pendingReports` | Trooper self-reports awaiting approval |
| `botRegistry` | Unlinked Telegram users |
| `config` | App config (active exercise ID) |

---

## Testing

```bash
# Test the parade state formatter without Firebase
npm run test:format
```

---

## Parade State Format

The system generates text in this format:

```
RIFLE RANGE ROAD CAMP PARADE STATE
110426 0800HRS
DAY 03/03
Total Strength: (01/09/06)

—————————————————

ATTACHMENTS: 00
DETACHMENTS: 00

Ops Manpower (Present strength/Ops Requirement)

RRRC: (01/07/06)/(01/04/03) 14/08

—————————————————

CURRENT STRENGTH: 14
(01/07/06)

COMD: 01/01
...
```

### Number format: `COMD / CBT / SVC`
- **Total Strength** = all soldiers in the section
- **Current Strength** = those physically present (excludes MA, UFD, leave, RSI, RSO)
- **Ops Requirement** = fixed for the exercise (e.g. 01/04/03)

### Status rules:
- **MA / UFD** → excluded from present lists, shown in ABSENT section
- **ESI (Excused Stay In)** profiles → automatically excluded on weekends
- **Profiles** (medical excuses) → shown in Status block only if soldier is present
# 9sir-parade-state
