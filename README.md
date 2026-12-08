# NPL Management Solution

NCC Bank Loan Recovery & Special Asset Management (NPL) system.

| | Dev | Server (Docker) |
|--|-----|-----------------|
| UI | http://127.0.0.1:5173 | http://\<server-ip\>:80 |
| Login | `admin` / `pass123` | `admin` / `pass123` |
| Env | — | root `.env` (optional) |

Laravel at repo root is scaffold only. The runnable app is `ncc-samd-prototype/`.

### Dev
```bash
cd ncc-samd-prototype
npm install
npm run dev
```

### Deploy on server
```bash
cp .env.example .env    # optional — change APP_PORT if needed
chmod +x build.sh
./build.sh
```

`build.sh` pulls latest git, builds the Docker image on the server, and starts the container.
