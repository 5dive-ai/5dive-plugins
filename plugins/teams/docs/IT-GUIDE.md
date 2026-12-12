# Add an AI agent to Microsoft Teams: a guide for your IT team

Each agent becomes its own contact in your Teams, like a colleague. Your IT team sets it up, in your own Microsoft 365, with your own admin rights. 5dive never gets access to your Microsoft 365. About 10 minutes per agent.

**You need**

- Microsoft 365 with Teams. Teams runs in Microsoft's cloud, so it needs internet.
- Admin rights in your Microsoft 365 to register a bot and upload a custom app.
- Root on your 5dive server.
- One HTTPS address Microsoft can reach, published through your VPN gateway, DMZ or firewall to a reverse proxy on the 5dive server itself. A 5dive cloud server already has one.

**Where messages go:** only between Microsoft Teams and your 5dive server. Nothing passes through 5dive's servers.

## 1. Fully offline server? Open Teams alone

Skip this if your server is not in local-only mode. On a local-only server, Teams is shut until you open it:

```
sudo 5dive config local-only allow teams
```

Only Teams messages go out, to Microsoft. Everything else stays offline, and `sudo 5dive config local-only check` still flags any other outside connection. Shut it again with `sudo 5dive config local-only deny teams`.

## 2. Register the bot (once per agent)

Either way works. Pick **single tenant**, so only your organisation can reach it.

- **Teams Developer Portal** (no Azure subscription): dev.teams.microsoft.com > **Tools** > **Bot management** > New bot. Then **Client secrets** > Add.
- **Azure portal**: **Azure Bot** > Create, type **Single Tenant**. Then **Channels** > add **Microsoft Teams**, and in the bot's app registration, **Certificates & secrets** > New client secret.

Note the bot's **App (client) ID**, your **Directory (tenant) ID**, and keep the secret's page open.

## 3. Connect the agent on your server

First save the bot's client secret on the server. It asks for it with hidden input, so it never lands in a chat, a log or the command line:

```
sudo 5dive secret write TEAMS_APP_PASSWORD --connector=teams-<agent>
```

Then connect:

```
sudo 5dive agent teams connect <agent> --app-id=<App ID> --tenant-id=<Directory ID> --endpoint=https://<your address>
```

It prints:

- **Endpoint**: where Microsoft will post messages.
- **Forward to**: your reverse proxy on the server sends your address's `/api/messages` here (`http://127.0.0.1:<port>`). The agent listens on the server itself only.
- **App package**: a small zip with the agent's name, role and face.

On a 5dive cloud server, leave out `--endpoint`: the address is made for you.

### Faster: one Microsoft sign-in

Instead of steps 2 to 4, 5dive can make the bot for you after one Microsoft sign-in:

```
sudo 5dive agent teams connect <agent> --microsoft --endpoint=https://<your address>
```

- **Once per server**, set up its browser (the sign-in runs in it): `sudo 5dive plugin install browser && sudo 5dive browser setup`.
- **First**, point your address at the port it names (`http://127.0.0.1:<port>`). Run it without `--endpoint` to see the port. Use a reverse proxy or a named tunnel: a quick tunnel's address changes on every restart.
- **Sign in** through the view it prints. If Microsoft asks to secure your account, **Not now** is fine. Then run the same command again for the **Add to Teams** link.
- **Only people you allow can write to the agent.** Someone new waits: `sudo 5dive people ls` shows them, `sudo 5dive people knock answer <number> allow` lets them in. Or add them first with `sudo 5dive people add`.

## 4. Point the bot at your server

Set the bot's **Messaging endpoint** to the **Endpoint** from step 3 (Developer Portal: **Bot management** > the bot > **Configure**; Azure: **Configuration**).

Every request is checked: Microsoft's signature, your bot's ID and your tenant. Anything else is refused.

## 5. Add the app to Teams

Teams admin center > **Teams apps** > **Manage apps** > **Upload new app** > the App package. Then make it available (setup or permission policies) to the people who should talk to the agent.

**Upload new app greyed out?** A new Microsoft 365 often shows "setting up your new app management experience" for a while. Do this instead:

1. Teams admin center > **Teams apps** > **Setup policies** > **Global** > turn **Upload custom apps** on > Save.
2. dev.teams.microsoft.com > **Apps** > **Import app** > the App package.
3. Open the app > **Preview in Teams** > **Add**.

## What people can do

- Message the agent 1:1, like a colleague.
- Add it to a group chat or a team channel and @mention it. It answers there, in the same thread, and knows who asked.
- Tap buttons when it asks a question with set answers.
- Send it files and get files back (Teams asks them to accept a file first; in a group or channel it can send only small images).

In a group or channel the agent reads only the messages that @mention it, not the rest of the chat (reading the whole chat would need extra Teams permissions, and is not offered yet). Each person keeps their own role there: a member's risky ask still waits for an admin, who approves in their own 1:1 chat with the agent.

**Added the agent before group chats existed?** Run the same connect command again, then upload the new App package over the old app (Teams admin center > **Manage apps** > the app > **Upload file**). If you used the one-sign-in way, open the agent's Add to Teams link again instead.

## Name your admins

Everyone you let in is a **member**: they can chat, ask and have the agent do its normal work. Running commands as root, paying, deleting, sending anything outside your company, and changing settings, keys or anyone's access need an **admin's** yes; the agent asks the admins in Teams with an Approve button, never the person who asked. Until you name one, nobody can approve. Name each admin by their Entra object ID (Teams admin center > **Users** > the person > **Object ID**), once per server, for all its agents:

```
sudo 5dive agent teams admins add <Object ID>
```

`5dive agent teams admins` lists them; `admins remove <Object ID>` takes one away. To let members do one kind without asking, for example delete files: `sudo 5dive agent teams admins members-may delete`. To make everyone equal again: `sudo 5dive agent teams admins check off`.

## Check, and turn off

- `5dive agent teams status <agent>`: connected, listening, reachable, last message time.
- `sudo 5dive agent teams disconnect <agent>`: turns it off and deletes the secret from your server. Then remove the app in the Teams admin center and delete the bot's client secret.

**If your company uses Claude Team or Enterprise:** an admin must allow channels for the Claude organisation, or the agent will not receive Teams messages.

## Phone numbers: each agent answers and calls on your Teams number

An agent can have its own phone number in your Teams. Calls to it are answered by the agent's voice, in the caller's language. What callers ask for lands on the agent's task board. The agent can also call out from that number, and people see your company's number. It can also interpret a phone call: it rings you, brings in the person you want to talk to, and translates both ways; what was said lands on its task board.

Everything stays yours. The number, your Azure Communication Services resource and the voice key are in your own accounts. Calls go between Microsoft, OpenAI and your 5dive server only. About 15 minutes once for your company, then 5 per agent.

**What you pay Microsoft and OpenAI (not 5dive)**

- **Teams Phone** licence, if you don't have one. It includes free licences for resource accounts (the "phone accounts" agents use).
- **A number** for each agent, from one of:
  - a **Calling Plan** from Microsoft. For calls out, the account needs the **Pay-As-You-Go Calling Plan**.
  - **Operator Connect**: a local phone company gives the number inside Teams. In Thailand, for example, AIS gives +66 numbers this way. Ask your operator to allow calls **out** from voice applications (resource accounts), not only from people.
  - **Direct Routing**, through your own phone system.
- **Azure Communication Services** call minutes, billed to your Azure subscription. A few cents per call.
- **The voice**: your own OpenAI API key, billed by OpenAI per minute of talk.

**Once for your company** (about 15 minutes)

1. **Register a calling app in your own Microsoft Entra ID** (Azure portal > App registrations > New registration, single tenant). Note its **Application (client) ID**. It is yours, in your tenant: 5dive never holds a consent to it.
2. **Make it a calling bot**: Azure portal > **Azure Bot** > Create, with that Application ID. Under **Channels** > **Microsoft Teams** > **Calling**, turn calling on and set the webhook to `https://eventgrid.azure.net`.
3. **Create one Azure Communication Services resource** (Azure portal). All your agents can share it. Note its **immutable resource id** (resource > Overview > JSON view) and its **connection string** (Keys). Pick the data location that matches your Microsoft 365.

**Once per agent** (about 5 minutes)

1. **Create the agent's phone account** in Teams PowerShell, with your calling app's ID:
   ```
   New-CsOnlineApplicationInstance -UserPrincipalName ann-phone@yourcompany.com -DisplayName "Ann" -ApplicationId <your calling app's ID>
   Set-CsOnlineApplicationInstance -Identity ann-phone@yourcompany.com -ApplicationId <your calling app's ID> -AcsResourceId <immutable resource id>
   Sync-CsOnlineApplicationInstance -ObjectId <its ObjectId> -ApplicationId <your calling app's ID>
   ```
   `Get-CsOnlineApplicationInstance` shows its **ObjectId**.
2. **Give it a licence and a number**: Microsoft 365 admin center > Licenses > **Microsoft Teams Phone Resource Account**. Then the number:
   ```
   Set-CsPhoneNumberAssignment -Identity ann-phone@yourcompany.com -PhoneNumber <+number> -PhoneNumberType <CallingPlan|OperatorConnect|DirectRouting>
   ```
3. **Connect the agent on your server.** The agent asks you, through a one-time secure link, for the connection string and an OpenAI API key. Then:
   ```
   sudo 5dive agent teams phone connect ann --number=+12065550123 --resource-account=<ObjectId> --tenant-id=<your tenant id> --acs-resource-id=<immutable resource id> --task=<the agent's task>
   ```
   It lets your Communication Services resource take calls for the number, and prints one web address with a private key in it.
4. **Send calls to the agent** (Azure portal): your Communication Services resource > **Events** > **+ Event Subscription**. Event type **Incoming Call**, endpoint **Web Hook** = the address from step 3. Under **Filters**, add an advanced filter `data.to.rawId` **String contains** the phone account's ObjectId, so each agent gets only its own calls.

Call the number. The agent answers.

**Check, and turn off**

```
5dive agent teams phone status ann
sudo 5dive agent teams phone disconnect ann
```

Disconnect stops the agent answering. The number stays yours in Teams; delete its Event Grid subscription too.
