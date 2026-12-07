#!/usr/bin/env bash
# Verification helper for Travel Planner. Drives the user's running dev stack:
#   frontend  next dev  http://localhost:3001  (frontend/)
#   backend   tsx       http://localhost:4000  (backend/, DB travel-planner on 127.0.0.1:27017)
# It never stops either server and never reseeds without the user's approval.
#
#   verify.sh up                 start a run: check the stack, start the frontend if it is down, make the evidence dir
#   verify.sh doctor             read-only: is this stack worth driving?
#   verify.sh login <userId>     sign in as a seed User for curl proofs; prints a cookie-jar path
#   verify.sh leftovers          read-only: list dev-DB documents named verify-* (your test data)
#   verify.sh reseed --user-approved   reset the dev DB to the 4 seed trips (wipes the user's own edits)
#   verify.sh down               end the run: drop scratch state, list leftovers; servers and evidence stay
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
RUNS="$ROOT/.verify-runs"
CURRENT="$RUNS/current"
WEB="http://localhost:3001"
API="http://localhost:4000"
MONGO="mongodb://127.0.0.1:27017"
DB_NAME="travel-planner"

die() { echo "verify: $*" >&2; exit 1; }
port_pid() { lsof -t -iTCP:"$1" -sTCP:LISTEN -n -P 2>/dev/null | head -1; }
pid_cwd() { lsof -a -p "$1" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | tail -1; }
run_dir() { [ -f "$CURRENT" ] || die "no active run (run: verify.sh up)"; echo "$RUNS/$(cat "$CURRENT")"; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

wait_for() { # url seconds label
  local i
  for ((i = 0; i < $2; i++)); do [ "$(code "$1")" = 200 ] && return 0; sleep 1; done
  die "$3 not ready after $2s ($1)"
}

cmd_up() {
  [ -n "$(port_pid 27017)" ] || die "MongoDB is not listening on 127.0.0.1:27017 (start the travel-mongo container)"
  local bpid; bpid="$(port_pid 4000)"
  [ -n "$bpid" ] || die "backend :4000 is down. Its env (NODE_ENV, MONGODB_URI, secrets) lives in the user's shell, not backend/.env, so ask the user to start it"
  [ "$(pid_cwd "$bpid")" = "$ROOT/backend" ] || die ":4000 is pid $bpid from $(pid_cwd "$bpid"), not Travel Planner's backend; ask the user"

  local fpid; fpid="$(port_pid 3001)"
  if [ -z "$fpid" ]; then
    if [ -f "$ROOT/frontend/.next/dev/lock" ] && kill -0 "$(sed -E 's/.*"pid":([0-9]+).*/\1/' "$ROOT/frontend/.next/dev/lock")" 2>/dev/null; then
      die "a Travel Planner next dev is already running on another port ($(cat "$ROOT/frontend/.next/dev/lock")); use it or ask the user"
    fi
    echo "verify: frontend :3001 is down, starting it (it stays running after the run)"
    mkdir -p "$RUNS"
    (cd "$ROOT/frontend" && nohup ./node_modules/.bin/next dev -p 3001 >"$RUNS/frontend-dev.log" 2>&1 &)
  elif [ "$(pid_cwd "$fpid")" != "$ROOT/frontend" ]; then
    die ":3001 is pid $fpid from $(pid_cwd "$fpid"), not Travel Planner's frontend; ask the user"
  fi
  wait_for "$API/api/health" 30 "backend"
  wait_for "$WEB/login" 180 "frontend"

  if [ -f "$CURRENT" ]; then
    echo "verify: reusing active run $(cat "$CURRENT")"
  else
    local id; id="$(date +%Y%m%d-%H%M%S)"
    mkdir -p "$RUNS/$id/evidence" "$RUNS/$id/.scratch"
    echo "$id" >"$CURRENT"
  fi
  echo "verify: up  web=$WEB  api=$API  db=$DB_NAME"
  echo "verify: evidence dir $(run_dir)/evidence"
}

cmd_doctor() {
  local ok=1
  check() { if eval "$2" >/dev/null 2>&1; then echo "  ok   $1"; else echo "  FAIL $1"; ok=0; fi; }
  check "MongoDB listening on :27017" '[ -n "$(port_pid 27017)" ]'
  check ":4000 is Travel Planner backend (cwd backend/)" '[ "$(pid_cwd "$(port_pid 4000)")" = "$ROOT/backend" ]'
  check "backend runs NODE_ENV=development (dev login enabled)" 'ps eww -o command= -p "$(port_pid 4000)" | grep -q "NODE_ENV=development"'
  check ":3001 is Travel Planner frontend (cwd frontend/)" '[ "$(pid_cwd "$(port_pid 3001)")" = "$ROOT/frontend" ]'
  check "GET $API/api/health = 200" '[ "$(code $API/api/health)" = 200 ]'
  check "GET $WEB/login renders Plan Trip" 'curl -s $WEB/login | grep -q "Plan Trip"'
  check "act sees seed trip tokyo-winter through $WEB/api" 'curl -s -H "Cookie: mock-user=act" $WEB/api/trips | grep -q tokyo-winter'
  check "active run with an evidence dir" '[ -d "$(run_dir)/evidence" ]'
  if [ $ok = 1 ]; then echo "doctor: healthy"; else echo "doctor: NOT healthy"; exit 1; fi
}

cmd_login() {
  local user="${1:?usage: verify.sh login <userId>}" dir jar status; dir="$(run_dir)"
  jar="$dir/.scratch/cookies-$user.txt"
  status="$(code -c "$jar" -H 'Content-Type: application/json' -d "{\"userId\":\"$user\"}" "$WEB/api/dev/login")"
  [ "$status" = 204 ] || die "dev login as $user failed (HTTP $status)"
  echo "$jar"
}

cmd_leftovers() {
  (cd "$ROOT/backend" && node --input-type=module -e "
    import { MongoClient } from 'mongodb';
    const c = await MongoClient.connect('$MONGO');
    const db = c.db('$DB_NAME');
    const re = /^verify-/i;
    const fields = ['name', 'title', 'displayName', 'text', 'note'];
    let n = 0;
    for (const { name } of await db.listCollections().toArray()) {
      if (name === 'requestLogs' || name === 'activities') continue;
      const docs = await db.collection(name).find({ \$or: fields.map((f) => ({ [f]: re })) }).toArray();
      for (const d of docs) { n++; console.log(name, d._id, fields.map((f) => d[f]).find(Boolean), d.tripId ? 'trip=' + d.tripId : ''); }
    }
    console.log(n ? n + ' verify-* document(s) left' : 'no verify-* documents left');
    await c.close();")
}

cmd_reseed() {
  [ "${1:-}" = "--user-approved" ] || die "reseed wipes the user's own dev data; ask first, then run: verify.sh reseed --user-approved"
  (cd "$ROOT/backend" && env NODE_ENV=development MONGODB_URI="$MONGO/$DB_NAME" \
    SESSION_SECRET="$(printf 'x%.0s' {1..32})" FILE_URL_SECRET="$(printf 'y%.0s' {1..32})" CORS_ORIGIN="$WEB" \
    ./node_modules/.bin/tsx src/seed/run.ts)
  echo "verify: reseeded $DB_NAME"
}

cmd_down() {
  local dir; dir="$(run_dir)"
  rm -rf "$dir/.scratch"
  rm -f "$CURRENT"
  cmd_leftovers
  echo "verify: run closed. servers left running. evidence kept at $dir/evidence"
}

case "${1:-}" in
  up) cmd_up ;;
  doctor) cmd_doctor ;;
  login) shift; cmd_login "$@" ;;
  leftovers) cmd_leftovers ;;
  reseed) shift; cmd_reseed "$@" ;;
  down) cmd_down ;;
  *) sed -n 2,13p "$0"; exit 2 ;;
esac
