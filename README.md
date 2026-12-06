# Backend Deep-Dive Series: Roadmap

One technology per project. Node.js only. Backend only. No frontend, no fancy UI, just APIs I can hit with curl / Postman / a script.

**The rule of the series:** each project uses **only its own tech** plus **PostgreSQL with raw SQL (no ORM)** as the ground truth. If I'm learning Redis, there is no Kafka, no queue, no other tool: just Redis sitting next to Postgres. Postgres is where the real data lives, so every claim about the tech ("the cache is fresh", "no message was lost", "stock is correct") can be **verified with a SQL query**. This forces me to understand what the tech can and can't do.

**Depth rule:** a project is "done" only when I can (a) explain every concept in its checklist without notes, (b) show it working through an API, and (c) deliberately break it and explain what happened.

---

## Postgres ground rules (apply to every project)

- **Driver:** `pg` (node-postgres) only. No Prisma, Drizzle, Knex, Sequelize, TypeORM, or any query builder.
- **Raw SQL, always parameterized** (`$1, $2, ...`). Never build SQL with string concatenation.
- **Schema:** numbered plain `.sql` migration files (`001_init.sql`, `002_add_index.sql`) and a tiny migration runner I write myself (~30 lines).
- **Connections:** one `pg.Pool` per service; transactions on a dedicated client (`BEGIN` / `COMMIT` / `ROLLBACK`, always `release()` in `finally`).
- **Data volume:** seed with `generate_series` or `COPY` (100k+ rows) so performance differences are actually visible.
- **Habit:** run `EXPLAIN (ANALYZE, BUFFERS)` on every non-trivial query and note what changed after adding an index.
- **Role of Postgres:** it is the **source of truth**. Redis, Kafka, Elasticsearch, and queues are speed layers or derived data. Every project has a "verify with SQL" check that proves the tech did what I think it did.

**SQL skills I practise across the series**
- [ ] Joins, CTEs, window functions, aggregates, `GROUP BY` / `HAVING`
- [ ] Indexes: B-tree, partial, composite, GIN (JSONB and full-text), and reading query plans
- [ ] Transactions, isolation levels, and the anomalies each one allows
- [ ] Row locks (`FOR UPDATE`, `SKIP LOCKED`, `NOWAIT`), advisory locks, deadlocks
- [ ] Upserts with `ON CONFLICT`, unique and `CHECK` constraints as the last line of defence
- [ ] Bulk loading with `COPY`, batched inserts, keyset pagination vs `OFFSET`
- [ ] `LISTEN` / `NOTIFY`, JSONB, `pg_stat_statements`, `pg_stat_activity`, `pg_locks`

---

## Overview

| # | Project | Tech | Core idea | Postgres (raw SQL) role |
|---|---------|------|-----------|-------------------------|
| 1 | Redis Data Structures & Caching | Redis | Every data type + caching patterns | Source of truth for cache-aside, invalidation, drift checks |
| 2 | Redis Advanced Toolkit | Redis | Rate limiting, locks, pub/sub, streams, Lua, HA | Row locks / `SKIP LOCKED` vs Redis locks, durable idempotency |
| 3 | Job Processing Engine | BullMQ | Queues, workers, retries, scheduling, flows | Job results, idempotent workers, enqueue-after-commit |
| 4 | Event Log Fundamentals | Kafka | Topics, partitions, consumer groups, offsets | Event sink, read models, offsets stored in the DB |
| 5 | Reliable Event Pipeline | Kafka | Delivery guarantees, transactions, DLQ, schemas | Real outbox/inbox, saga state, optional CDC |
| 6 | Containerized Multi-Service App | Docker | Images, networks, volumes, Compose | Containerised Postgres: volumes, init scripts, backup/restore |
| 7 | Deploy to a Cluster | Docker + Kubernetes | Pods, services, scaling, rolling updates, Helm | StatefulSet, migrations as a Job, connection limits |
| 8 | Observability Stack | Prometheus + Grafana + OpenTelemetry | Metrics, traces, logs, alerts | Postgres metrics, query tracing, slow-query hunting |
| 9 | Search Engine | Elasticsearch | Mappings, analyzers, query DSL, aggregations | Source of truth, Postgres to ES sync, PG full-text vs ES |
| 10 | Load Balancer & Scaling Patterns | Nginx / HAProxy + custom Node LB | Algorithms, health checks, resilience | Shared state, read replicas, lag, pooling |
| 11 | **Mega Project** | Everything | Flash-sale / ticket-booking platform | System of record for every service |

Suggested pace: 3 to 5 days per project, 1 week for the heavier ones (5, 7, 8). Mega project: 2 to 3 weeks.

---

## Standard folder structure (every project)

```
01-redis-data-structures/
├── README.md          # what I built + what I learned (written at the end)
├── NOTES.md           # concept notes, gotchas, "aha" moments
├── docker-compose.yml # only the tech under study + Postgres
├── sql/
│   ├── migrations/    # numbered plain .sql files (001_init.sql, ...)
│   ├── seed.sql       # bulk data via generate_series / COPY
│   └── queries/       # raw queries I write, tune, and EXPLAIN
├── src/
│   ├── index.js
│   ├── db.js          # pg Pool + small query/transaction helpers
│   ├── routes/
│   └── services/
├── scripts/           # load tests, failure simulations
└── requests.http      # API calls to test everything (VS Code REST Client)
```

**Per-project workflow**
1. Read the official docs for the tech (not a tutorial) and skim the concept checklist.
2. Design the Postgres schema in raw SQL (migrations + seed data) before writing any API.
3. Build the APIs one concept at a time.
4. Run the "Break it" experiments and use SQL queries to verify what really happened.
5. Write `NOTES.md` in my own words. Finish with a "What I'd explain in an interview" section.

---

## Project 1: Redis Data Structures & Caching

**Goal:** Know every Redis data type and when to use which. Learn caching as a discipline, not just `SET key value`.

**Stack:** Node.js + Express + `ioredis` + `pg` (raw SQL). Postgres is the source of truth; Redis is the speed layer in front of it.

**What to build**
- `POST/GET/DELETE /strings`: counters, TTL, `INCR`, `SETNX`, `GETSET`, `MSET/MGET`
- `/users` stored as **hashes** (profile fields, partial updates with `HSET`, `HINCRBY`)
- `/queue` simple FIFO/LIFO using **lists** (`LPUSH`, `RPOP`, `BRPOP`, `LRANGE`, `LTRIM` for "last N items")
- `/tags` and `/followers` using **sets** (union, intersection, difference: mutual followers, recommendations)
- `/leaderboard` using **sorted sets** (`ZADD`, `ZRANGE`, `ZREVRANK`, `ZINCRBY`, score ranges)
- `/visitors` using **HyperLogLog** (unique counts) and **bitmaps** (daily active users, `BITCOUNT`, `BITOP`)
- `/nearby` using **geo** (`GEOADD`, `GEOSEARCH`)
- A real slow data source: Postgres with 200k+ seeded rows (`users`, `products`, `orders`, `order_items`) and a few expensive queries (joins, aggregates) to practice caching against

**Postgres (raw SQL) angle**
- `GET /products/:id` implemented 3 ways (direct SQL, cache-aside, write-through) and compared under the same load test
- `PUT /products/:id` updates Postgres, then invalidates or updates the cache; try both orders and see which one can leave stale data
- Leaderboard source of truth is a `scores` table; a warm-up job rebuilds the Redis sorted set from SQL (`ORDER BY ... LIMIT`) after a flush
- `GET /debug/consistency/:id` compares the cached value with the row in Postgres
- A deliberately expensive report query (multi-join + `GROUP BY`) cached with TTL jitter

**Concept checklist**
- [ ] All data types and their internal encodings (`OBJECT ENCODING`: listpack, hashtable, skiplist, intset)
- [ ] Key naming conventions and namespacing (`user:123:profile`)
- [ ] TTL, `EXPIRE`, `PERSIST`, lazy vs active expiry
- [ ] Eviction policies (`allkeys-lru`, `volatile-ttl`, `noeviction`, LFU) and `maxmemory`
- [ ] Caching patterns: cache-aside, read-through, write-through, write-behind
- [ ] Cache problems: **stampede**, **penetration**, **avalanche**, and how to fix each (locking, null caching, TTL jitter)
- [ ] `SCAN` vs `KEYS` (why `KEYS` is dangerous)
- [ ] Pipelining vs `MULTI/EXEC` transactions, and `WATCH` for optimistic locking
- [ ] Big keys / hot keys, `MEMORY USAGE`, `redis-cli --bigkeys`
- [ ] Persistence: RDB snapshots vs AOF, and trade-offs
- [ ] Postgres side: `pg.Pool` sizing, parameterized queries, `EXPLAIN ANALYZE`, and when adding an index is a better fix than adding a cache
- [ ] Invalidation strategies against a real DB (TTL-only, delete-on-write, update-on-write) and the stale-data window of each
- [ ] The dual-write problem: DB commit succeeds but the cache update fails

**Break it**
- Fill memory to `maxmemory` and watch each eviction policy behave differently.
- Fire 1,000 concurrent requests at an expired hot key and observe the stampede, then fix it.
- Kill Redis, restart it, and see what survived under RDB-only, AOF-only, and neither.
- Update a row directly in `psql` (bypassing the API) and measure how long the cache keeps serving stale data.
- Flush Redis during load and watch Postgres connections and CPU spike (cold-cache thundering herd).
- Make the cache write fail after the DB commit and find the inconsistency with the consistency endpoint.

**Done when:** I can pick the right data structure for any given problem and explain the memory/time trade-off.

---

## Project 2: Redis Advanced Toolkit

**Goal:** Use Redis as more than a cache: coordination, messaging, and scripting. Then learn how it scales and stays up.

**Stack:** Node.js + `ioredis` + `pg` (raw SQL). Redis (standalone, then Sentinel, then Cluster via Docker Compose) next to a single Postgres.

**What to build**
- **Rate limiter API** with 3 algorithms side by side: fixed window, sliding window log, token bucket (as a Lua script). Compare them under load.
- **Distributed lock** endpoint (`SET NX PX` + safe release via Lua), then implement **Redlock** and note its criticisms
- **Session store** with sliding expiration
- **Pub/Sub chat-style API** (SSE endpoint that streams published messages)
- **Redis Streams** event log with consumer groups (`XADD`, `XREADGROUP`, `XACK`, `XPENDING`, `XCLAIM`)
- **Idempotency key** middleware (prevent duplicate POSTs)
- **Lua scripts**: atomic "check stock and decrement", loaded via `SCRIPT LOAD` / `EVALSHA`

**Postgres (raw SQL) angle**
- `inventory` (`product_id`, `stock`, `version`) and `purchases` tables; a **unique constraint on `idempotency_key`** is the durable backstop behind the Redis idempotency check
- **Oversell lab**: `POST /buy` implemented 5 ways and load-tested against the same stock: (1) naive read-then-update (broken), (2) `UPDATE ... SET stock = stock - 1 WHERE stock > 0`, (3) `SELECT ... FOR UPDATE` in a transaction, (4) optimistic locking with a `version` column, (5) Redis Lua decrement then async persist to Postgres
- **Lock comparison**: Postgres advisory locks (`pg_advisory_xact_lock`) vs the Redis lock on the same workload
- **Job claiming** with `SELECT ... FOR UPDATE SKIP LOCKED` as a Postgres-only work queue, compared with Redis Streams consumer groups
- Streams consumer persists events with `INSERT ... ON CONFLICT DO NOTHING` (idempotent writes)
- `LISTEN` / `NOTIFY` vs Redis Pub/Sub: same chat-style API, compare delivery behaviour
- Rate-limit hits and lock acquisitions written to an `audit_log` table (batched inserts) so I can query what actually happened

**Concept checklist**
- [ ] Atomicity: why Lua scripts and `MULTI` exist; single-threaded execution model
- [ ] Pub/Sub (fire and forget) vs Streams (durable, replayable): when each fits
- [ ] Streams consumer groups, pending entries list, message claiming, trimming (`MAXLEN`)
- [ ] Distributed lock pitfalls: expiry mid-work, clock drift, fencing tokens
- [ ] Replication (primary/replica), replication lag, `WAIT`
- [ ] Sentinel: failover, quorum, how clients discover the primary
- [ ] Cluster: 16384 hash slots, hash tags (`{user:1}`), `MOVED`/`ASK`, cross-slot limitation
- [ ] Keyspace notifications, `CLIENT` commands, `SLOWLOG`, `INFO`, `MONITOR`
- [ ] Connection pooling and reconnect strategies in `ioredis`
- [ ] Postgres transactions and isolation levels (read committed vs repeatable read vs serializable) and the anomalies each allows
- [ ] Row locks (`FOR UPDATE`, `SKIP LOCKED`, `NOWAIT`), deadlocks, advisory locks
- [ ] Optimistic vs pessimistic concurrency; why a DB constraint is the last line of defence even when Redis guards the front door
- [ ] Redis-then-DB write ordering and what happens when the second write fails

**Break it**
- Kill the primary under Sentinel mid-traffic and measure how many requests fail.
- Run a multi-key command on Cluster and hit `CROSSSLOT`; fix it with hash tags.
- Let a lock expire while the worker is still running; show the double-execution bug.
- Run the oversell lab with the naive version, prove stock went negative with SQL, then re-run every fix and compare throughput and correctness.
- Crash the app after the Redis decrement but before the Postgres write; reconcile Redis stock against `inventory` with a query.
- Create a deadlock in Postgres on purpose (two transactions locking rows in opposite order) and read the error.

**Done when:** I can design a rate limiter or lock from scratch and defend my algorithm choice.

---

## Project 3: Job Processing Engine (BullMQ)

**Goal:** Master background job processing: reliability, scheduling, concurrency control.

**Stack:** Node.js + BullMQ (Redis as the backing store) + `pg` (raw SQL) for business data and job results + `bull-board` for inspecting (the only "UI", optional).

**What to build**
- `POST /jobs/email`, `/jobs/report`, `/jobs/image-resize` (fake workloads) with separate queues
- **Worker** processes with configurable concurrency
- **Delayed jobs** (`POST /jobs/remind?in=60s`)
- **Repeatable jobs / cron** (`upsertJobScheduler`)
- **Priority queue** (VIP jobs jump ahead)
- **Retries with backoff** (fixed and exponential), plus custom backoff strategy
- **Flows** (parent/child jobs: "generate report" waits for 3 child jobs)
- **Rate-limited queue** (max N jobs per duration, per-group limiting)
- **Dead-letter handling**: failed jobs moved to a separate queue after max attempts
- `GET /jobs/:id` for status, progress, return value; `DELETE` to cancel/remove

**Postgres (raw SQL) angle**
- `email_log`, `reports`, `images` tables; every job writes its outcome to Postgres
- **Idempotent workers**: a unique key per business action plus `INSERT ... ON CONFLICT DO NOTHING`, so a job that runs twice leaves one row
- **Enqueue after commit**: insert the row, then enqueue the job; show the bug when the enqueue happens before the commit, then fix it (and compare with an outbox table polled using `SKIP LOCKED`)
- **Report job** running a heavy aggregate (CTEs, window functions) over a 1M-row `events` table and storing the result
- **Bulk import job** using `COPY` (streamed CSV) with progress reporting
- **Cleanup cron** deleting old rows in batches (`DELETE ... WHERE id IN (SELECT ... LIMIT n)`) to avoid long locks
- `job_audit` table filled from `QueueEvents` (completed / failed / stalled) to compare BullMQ's view with the database's view

**Concept checklist**
- [ ] Queue, Worker, QueueEvents, FlowProducer, and how they map onto Redis keys
- [ ] Job lifecycle: waiting, active, completed, failed, delayed, paused, waiting-children
- [ ] Concurrency vs multiple worker processes vs sandboxed processors (separate process/thread)
- [ ] **Stalled jobs** and the lock/heartbeat mechanism
- [ ] Idempotent job design (jobs *will* run more than once)
- [ ] Job deduplication / custom `jobId`
- [ ] Progress reporting and events
- [ ] Graceful shutdown (finish active jobs on SIGTERM)
- [ ] `removeOnComplete` / `removeOnFail` and Redis memory growth
- [ ] Queue pausing, draining, obliterating
- [ ] Why `maxmemory-policy` must be `noeviction` for BullMQ
- [ ] Exactly-once *effects* on top of at-least-once jobs: transactions, unique constraints, `ON CONFLICT`
- [ ] Postgres pool size vs worker concurrency (concurrency 50 with a pool of 10 means jobs wait on the pool)
- [ ] Redis queue state vs Postgres state: which one wins when they disagree

**Break it**
- `kill -9` a worker mid-job and watch the stalled-job recovery.
- Throw errors randomly and watch retry/backoff timelines.
- Enqueue 100k jobs and tune concurrency to find the throughput ceiling.
- Kill the worker after the Postgres commit but before the job is acknowledged; prove the retry doesn't duplicate rows.
- Set worker concurrency above the pool size and watch queries queue on the pool.
- Flush Redis, use Postgres to find which jobs were lost, and rebuild the queue from SQL.

**Done when:** I can explain exactly what happens to a job if the worker, Redis, or the producer dies at any moment.

---

## Project 4: Event Log Fundamentals (Kafka)

**Goal:** Understand Kafka as a **distributed commit log**, not "just a queue".

**Stack:** Node.js + `kafkajs` (or `@confluentinc/kafka-javascript`). Kafka in **KRaft mode** (no ZooKeeper) via Docker Compose, plus Kafka UI or `kcat` for peeking. `pg` (raw SQL) with Postgres as the event sink and read-model store.

**What to build**
- **Producer API**: `POST /events` with key, topic, headers; choose partition strategy
- **Consumer service** with consumer groups: run 1, 2, 3, 4 instances and watch rebalancing
- **Topic admin API**: create/delete/describe topics, change partitions
- **Replay endpoint**: reset consumer group offsets (to earliest, latest, timestamp)
- **Ordering demo**: prove per-key ordering and the lack of global ordering
- **Multiple consumer groups** reading the same topic independently (analytics vs notifications)
- 3-broker cluster with replication factor 3

**Postgres (raw SQL) angle**
- Consumer **sink**: writes every event into an `events` table with a unique key on (`topic`, `partition`, `offset`), using batched multi-row inserts
- **Read model**: a consumer maintains `order_stats` / `user_activity` tables with `INSERT ... ON CONFLICT DO UPDATE`
- **Offsets in Postgres**: a manual-offset consumer that stores offsets in the **same transaction** as the data, compared with committing offsets to Kafka
- **Producer from Postgres**: a poller reads new rows from an `orders` table and publishes them (the naive version of the outbox in project 5)
- `GET /lag-vs-db` compares Kafka consumer lag with `max(offset)` per partition stored in Postgres
- Verification query: row counts and ordering per key in Postgres must match what was produced

**Concept checklist**
- [ ] Broker, topic, partition, segment, offset, log retention (time and size)
- [ ] Keys and partitioning (default hash partitioner), custom partitioner
- [ ] Consumer groups, partition assignment, **rebalancing** (eager vs cooperative)
- [ ] Offset commit: auto vs manual, `__consumer_offsets`
- [ ] Replication: leader, followers, **ISR**, `min.insync.replicas`
- [ ] Producer `acks` (0, 1, all) and the durability/latency trade-off
- [ ] Batching, `linger.ms`, compression (gzip/snappy/lz4/zstd)
- [ ] Consumer lag and how to measure it
- [ ] Retention vs **log compaction** (and tombstones)
- [ ] KRaft vs ZooKeeper, controller quorum
- [ ] Heartbeats, `session.timeout.ms`, `max.poll.interval.ms`
- [ ] Tuning consumer batch size together with Postgres insert batch size
- [ ] Idempotent sinks: natural keys vs (topic, partition, offset) keys
- [ ] Offset storage: Kafka vs an external store, and exactly-once *effect* when the sink is transactional

**Break it**
- Run more consumers than partitions; see the idle consumers.
- Kill a broker (leader for some partitions) and observe leader election.
- Make a consumer slow and watch lag grow, then trigger a rebalance storm.
- Crash the consumer between the Postgres insert and the Kafka offset commit; prove duplicates appear, then remove them using the unique key.
- Slow Postgres down (hold a lock from another session) and watch lag grow until `max.poll.interval.ms` triggers a rebalance.
- Replay a topic from the earliest offset into an empty table and diff it against the original with SQL.

**Done when:** I can size partitions for a workload and explain exactly why ordering is only per-partition.

---

## Project 5: Reliable Event Pipeline (Kafka, advanced)

**Goal:** Build correct systems on top of Kafka: delivery guarantees, failure handling, schemas.

**Stack:** Node.js + Kafka + Schema Registry (Avro or JSON Schema). `pg` (raw SQL). Kafka is the only transport; Postgres holds each service's state, outbox, and inbox (one database or schema per service).

**What to build**
- **Order event flow** across 3 small consumer services: `orders` → `payments` → `shipping`, each producing the next event
- **Idempotent producer** + **transactions** (`consume → process → produce` atomically, i.e. exactly-once semantics)
- **Retry topics + Dead Letter Topic** (`orders.retry.5s`, `orders.retry.1m`, `orders.dlt`) with a re-drive API
- **Schema evolution**: add a field with backward/forward compatibility, and break it on purpose
- **Outbox pattern** (real): write the business row and the event row in one Postgres transaction, then a relay publishes it
- **Compacted topic** as a "latest state" table (`user-profile`)
- **Idempotent consumer** (dedupe by event ID)
- Optional: a Kafka Connect file/sink connector demo

**Postgres (raw SQL) angle**
- Per-service schemas: `orders`, `payments`, `shipments`, each with its own tables
- **`outbox` table** written in the same transaction as the business row; a **relay** claims rows with `FOR UPDATE SKIP LOCKED`, publishes, and marks them sent (run 2 relays to prove nothing is sent twice)
- **`inbox` / `processed_events` table** with a unique `event_id`, inserted in the same transaction as the side effect (idempotent consumer)
- **Saga state table** (`saga_id`, `step`, `status`, `updated_at`) so any stuck order can be found with one query; compensating actions on failure
- **DLT re-drive** that records each attempt in a `dead_letters` table
- Optional: replace the polling relay with **CDC** (logical replication / Debezium) and compare latency and complexity
- Invariant checks in SQL: no order is `PAID` without a payment row, no payment without an order, no event published twice

**Concept checklist**
- [ ] At-most-once vs at-least-once vs exactly-once, and what EOS really guarantees (and doesn't)
- [ ] `enable.idempotence`, producer epochs, transactional IDs, `read_committed`
- [ ] Poison messages and why blocking on one is dangerous
- [ ] Retry strategies and DLQ design
- [ ] Saga / choreography vs orchestration with events
- [ ] Schema Registry, compatibility modes (BACKWARD, FORWARD, FULL)
- [ ] Event design: event vs command, event versioning, envelope (id, type, timestamp, correlation ID)
- [ ] Out-of-order and duplicate handling
- [ ] Consumer-side backpressure (`pause`/`resume`)
- [ ] Monitoring: lag, under-replicated partitions, request rates
- [ ] The **dual-write problem**: why "update DB, then publish to Kafka" is unsafe and how the outbox fixes it
- [ ] Polling relay vs log-based CDC (WAL, replication slots, and the disk-growth risk of an unused slot)
- [ ] Why a Postgres transaction and a Kafka transaction can't be one atomic unit, and what to do instead (inbox + idempotency)
- [ ] Outbox table growth, indexing, and cleanup

**Break it**
- Crash a consumer between "process" and "commit"; show duplicates, then fix them with idempotency.
- Publish a malformed message and make sure the pipeline survives it.
- Deploy an incompatible schema and watch the registry reject it.
- Crash the service between the DB commit and the Kafka publish (without outbox: lost event; with outbox: delivered later).
- Run two outbox relays with and without `SKIP LOCKED` and count duplicates.
- Run the invariant SQL checks after a chaos run to prove nothing was lost or duplicated.

**Done when:** I can draw the failure timeline for any step in the pipeline and say what the system does.

---

## Project 6: Containerized Multi-Service App (Docker)

**Goal:** Understand Docker deeply: images, layers, networking, storage, security, not just `docker run`.

**Stack:** Node.js APIs + whatever databases the containers need (this one is *about* Docker, so containers are the point).

**What to build**
- A 3-service app: `api`, `worker`, `db` (Postgres), plus `redis` as a stand-in dependency
- **Dockerfile v1 (naive)** → v2 (layer caching) → v3 (**multi-stage**, slim/distroless, non-root user). Compare image sizes.
- **docker-compose.yml** with healthchecks, `depends_on: condition: service_healthy`, env files, profiles
- **Dev vs prod** compose overrides (`docker-compose.override.yml`), with bind mounts and hot reload in dev
- Custom **networks** (frontend/backend isolation), service discovery by name
- **Volumes**: named volume vs bind mount, DB persistence, backup/restore
- `GET /health`, `GET /ready`, and graceful shutdown on `SIGTERM`
- A script that pushes an image to a registry (Docker Hub or GHCR)

**Postgres (raw SQL) angle**
- Postgres container with a **named volume**, `POSTGRES_PASSWORD_FILE` via Docker secrets, and a `pg_isready` healthcheck
- **Init scripts** mounted at `/docker-entrypoint-initdb.d` (schema + seed), and a **one-shot migration container** (the same plain-SQL runner) that runs before the API starts
- **Backup and restore**: `pg_dump` / `pg_restore` through `docker exec`, then destroy the container and volume and restore into a fresh one
- **Major-version upgrade drill** (e.g. 15 to 16) via dump/restore, and see why the old volume can't just be reused
- API connects through the Compose service name with retry on startup (and why `depends_on` alone isn't enough)
- Tune `shared_buffers` / `max_connections` through a mounted config together with the container memory limit

**Concept checklist**
- [ ] Image layers, union filesystem, build cache invalidation, `.dockerignore`
- [ ] `CMD` vs `ENTRYPOINT`, exec form vs shell form (and why PID 1 and signals matter in Node)
- [ ] `ARG` vs `ENV`, build-time vs runtime config, **never bake secrets into images**
- [ ] BuildKit features: cache mounts, secret mounts, multi-platform builds
- [ ] Bridge, host, none, and overlay networks; port publishing vs `EXPOSE`
- [ ] Resource limits (`--memory`, `--cpus`), restart policies, OOM kills
- [ ] Container security: non-root, read-only filesystem, dropped capabilities, image scanning
- [ ] Logging drivers and `docker logs`
- [ ] Tagging strategy (never rely on `latest`)
- [ ] `docker exec`, `inspect`, `stats`, `system df`, `prune`
- [ ] Stateful containers: why data must live in volumes, volume drivers, permissions on mounted data
- [ ] Postgres container behaviour: init scripts only run on an empty data dir, graceful shutdown, `shm_size`
- [ ] Container-to-DB networking and DNS, and keeping the DB off published ports in the prod compose file

**Break it**
- Set a memory limit below what the app needs and watch the OOM kill.
- Run `node` as PID 1 without a signal handler and see why `docker stop` takes 10 seconds.
- Delete a container with and without a named volume.
- Change `POSTGRES_PASSWORD` after the first start and see why it has no effect.
- Kill the Postgres container with `-9` mid-write and read the crash recovery in the logs.
- Give Postgres a memory limit below what its config needs and watch it fail.

**Done when:** I can shrink an image from ~1 GB to under ~150 MB and explain each step.

---

## Project 7: Deploy to a Cluster (Docker + Kubernetes)

**Goal:** Run the Project 6 app on Kubernetes and learn what the orchestrator gives me.

**Stack:** `kind` or `minikube` locally, `kubectl`, Helm. Same Node.js services, now as K8s workloads, with Postgres (raw SQL via `pg`) running in the cluster.

**What to build**
- **Deployments** for `api` and `worker`; **StatefulSet** for Postgres with a **PersistentVolumeClaim**
- **Services** (ClusterIP, NodePort), and **Ingress** (nginx-ingress) routing by path/host
- **ConfigMap** and **Secret** injection (env vars and mounted files)
- **Probes**: liveness, readiness, startup, wired to `/health` and `/ready`
- **Resource requests/limits**, **HPA** (autoscale on CPU, then on a custom metric if possible)
- **Rolling update** and **rollback** (`kubectl rollout undo`), with `maxSurge`/`maxUnavailable` tuning
- **Job** and **CronJob** (run a cleanup task)
- A **Helm chart** for the whole app with `values-dev.yaml` / `values-prod.yaml`
- **Namespaces** and a basic **NetworkPolicy**

**Postgres (raw SQL) angle**
- Postgres **StatefulSet** + headless Service + PVC; credentials in a **Secret**
- **Migrations as a Kubernetes Job** (or Helm pre-install / pre-upgrade hook) running the plain-SQL runner, compared with an `initContainer` when several replicas start at once
- **Readiness probe** that checks DB connectivity (and the argument against making liveness depend on the DB)
- **Backup CronJob** running `pg_dump` to a PVC or object store; restore into a fresh namespace
- **Connection budget**: `replicas x pool size` against `max_connections`; add **PgBouncer** as a Deployment in front of Postgres
- **Zero-downtime schema change** during a rolling update (expand/contract: add column as nullable, backfill, then enforce)

**Concept checklist**
- [ ] Control plane vs nodes: API server, etcd, scheduler, controller manager, kubelet, kube-proxy
- [ ] Pod, ReplicaSet, Deployment relationships and the reconciliation loop
- [ ] Service types and how kube-proxy/DNS (`svc.namespace.svc.cluster.local`) work
- [ ] Probes: what each one does when it fails
- [ ] QoS classes (Guaranteed, Burstable, BestEffort), OOMKilled, CPU throttling
- [ ] Scheduling: node selectors, affinity/anti-affinity, taints and tolerations
- [ ] PV, PVC, StorageClass; why StatefulSets exist
- [ ] RBAC and ServiceAccounts (basics)
- [ ] PodDisruptionBudget and graceful termination (`terminationGracePeriodSeconds`, `preStop`)
- [ ] Debugging: `describe`, `logs`, `exec`, `port-forward`, `top`, events, `CrashLoopBackOff`, `ImagePullBackOff`
- [ ] Running a database on K8s: what StatefulSets guarantee (stable identity, ordered start) and what they don't (replication, failover)
- [ ] Migration strategies during rolling deploys (old and new app versions hitting the same schema)
- [ ] Graceful shutdown: closing the `pg` pool on SIGTERM

**Break it**
- Delete pods randomly while sending traffic; confirm zero downtime (or find out why not).
- Deploy a bad image and a failing readiness probe; watch rollout stall and roll back.
- Load test to trigger the HPA and watch it scale up and down.
- Scale the API to 20 replicas and exhaust Postgres `max_connections`; fix it with a smaller pool and PgBouncer.
- Delete the Postgres pod and confirm the data survives through the PVC; then delete the PVC and see what happens.
- Roll out a migration that renames a column while old pods are still running, watch the errors, then redo it with expand/contract.

**Done when:** I can take a Docker Compose app and write its K8s manifests from scratch, then explain every field.

---

## Project 8: Observability Stack (Prometheus + Grafana + OpenTelemetry)

**Goal:** See inside a running system with metrics, traces, and logs, and alert on what matters.

**Stack:** Two or three tiny Node.js services that call each other over HTTP, plus Prometheus, Grafana, Alertmanager, OpenTelemetry Collector, and Jaeger/Tempo (+ Loki for logs). Part of the service chain is backed by Postgres (raw SQL via `pg`) with `postgres_exporter` alongside.

**What to build**
- **Instrumented services** (`service-a` → `service-b` → `service-c`) with artificial latency and random errors
- **Metrics** via `prom-client`: default metrics + custom Counter, Gauge, Histogram, Summary exposed at `/metrics`
- **RED** (Rate, Errors, Duration) metrics middleware for every route
- **Prometheus** scraping config, recording rules, and alert rules
- **Alertmanager** routing (log to a webhook endpoint I run myself)
- **Grafana dashboards as code** (provisioned JSON): RED dashboard, Node.js runtime dashboard (event loop lag, heap, GC)
- **OpenTelemetry SDK** auto + manual instrumentation → **OTel Collector** → Jaeger/Tempo
- **Context propagation** across HTTP calls (W3C `traceparent`) and correlation of **trace ID in logs**
- **Structured logging** (pino) shipped to Loki and queryable from Grafana
- A `/chaos` endpoint to inject latency, errors, and memory leaks on demand

**Postgres (raw SQL) angle**
- `service-b` and `service-c` run real queries on a seeded Postgres (orders, customers, items)
- **`postgres_exporter`** scraped by Prometheus; Grafana dashboard for connections, transactions/sec, cache hit ratio, locks, table/index sizes, dead tuples
- **`pg.Pool` metrics** as Gauges (total, idle, waiting clients) plus a histogram of query durations labelled by query *name* (never by SQL text or parameters)
- **OTel `pg` instrumentation** so each SQL statement shows up as a span inside the trace
- **`pg_stat_statements`** enabled, with an endpoint that lists the top queries by total time
- Deliberate problems: an **N+1 query endpoint**, a **missing-index slow query**, a **long-held lock**, and a **connection leak**
- Alerts: pool saturation, slow-query rate, connections near `max_connections`, deadlocks
- Slow query log (`log_min_duration_statement`) shipped to Loki

**Concept checklist**
- [ ] Pull vs push model; scrape intervals, targets, relabeling
- [ ] Metric types and when to use each; **histogram buckets** and `histogram_quantile`
- [ ] PromQL: `rate`, `irate`, `increase`, `sum by`, `topk`, `offset`, aggregation over time
- [ ] **Cardinality**: why putting `userId` in a label kills Prometheus
- [ ] Golden signals, RED, USE methods; SLI / SLO / error budgets
- [ ] Alerting: `for:` duration, severity, grouping, inhibition, silencing; alert on symptoms, not causes
- [ ] OpenTelemetry concepts: signals, SDK vs API, resource attributes, spans, span links, baggage
- [ ] Collector pipeline: receivers → processors (batch, tail/head sampling) → exporters
- [ ] Sampling strategies and their cost trade-offs
- [ ] Node.js specifics: event loop lag, async context (`AsyncLocalStorage`), GC metrics
- [ ] Trace propagation through async boundaries (this gets reused for Kafka/BullMQ in the mega project)
- [ ] Database golden signals: connections, saturation, cache hit ratio, lock waits, replication lag, bloat
- [ ] Sanitising SQL in spans (no parameters, no PII) and naming queries to keep cardinality low
- [ ] Reading `EXPLAIN ANALYZE` output once a trace points at the slow query

**Break it**
- Inject latency into `service-c` and find it *only* via the trace waterfall.
- Create a high-cardinality label and watch Prometheus memory.
- Write an alert, trigger it, and tune it until it's neither noisy nor silent.
- Add a missing-index query and find it via trace waterfall, then span, then `EXPLAIN ANALYZE`; fix it with an index and watch the dashboard recover.
- Leak pool clients (forget `release()`) and catch it from the pool-waiting gauge before requests time out.
- Hold a lock in one `psql` session and find the blocked queries through `pg_locks` / `pg_stat_activity`.

**Done when:** given "users say it's slow", I can go from dashboard → trace → log line → root cause.

---

## Project 9: Search Engine (Elasticsearch)

**Goal:** Learn how search actually works: inverted indexes, analysis, relevance, not just `match_all`.

**Stack:** Node.js + official `@elastic/elasticsearch` client. Elasticsearch (+ Kibana for Dev Tools only). `pg` (raw SQL). Postgres is the source of truth: a JSON/CSV dataset (products, movies, or articles; 100k+ rows) is loaded into it with `COPY`, and Elasticsearch is the derived search index.

**What to build**
- `POST /index` create index with explicit **mappings** and **settings**; `POST /bulk` for bulk import
- `GET /search?q=` full-text with `multi_match`, boosting, and field weighting
- **Filters + facets**: category, price range, brand with aggregation counts
- **Autocomplete**: edge n-gram analyzer *and* completion suggester (compare both)
- **Fuzzy search** and typo tolerance; "did you mean" (phrase suggester)
- **Highlighting**, pagination (`from/size` vs `search_after` vs PIT)
- **Aggregations API**: terms, histogram, date_histogram, avg/stats, nested aggs
- **Custom analyzer** (lowercase, stemmer, synonyms, stopwords) and a `/analyze` debug endpoint
- **Zero-downtime reindex** with aliases (`products_v1` → `products_v2`)
- **Relevance tuning**: `function_score`, `explain` API to see why doc A ranked above doc B

**Postgres (raw SQL) angle**
- `products`, `categories`, `brands` tables with proper indexes and a JSONB column for attributes
- **Initial sync**: stream rows with a server-side cursor (`pg-cursor` / `pg-query-stream`) into the ES `_bulk` API in batches
- **Incremental sync**: poll on `updated_at` + id, handle soft deletes (`deleted_at`) and hard deletes, and keep the checkpoint in a Postgres `sync_state` table
- **`/search/pg`**: the same search in Postgres with `ILIKE`, `pg_trgm` (fuzzy), and `tsvector` + GIN + `ts_rank`; **`/search/es`** for Elasticsearch; benchmark speed and relevance on identical queries
- **Consistency checker**: `GET /sync/verify` compares counts and checksums per category between Postgres and ES and lists drifted IDs; `POST /sync/repair` fixes them
- Facets and filters in ES return IDs; the API then **hydrates** full rows from Postgres with `WHERE id = ANY($1)` (compare with serving everything from ES `_source`)

**Concept checklist**
- [ ] Inverted index, terms, postings, doc values, `_source`
- [ ] Analyzers: character filters → tokenizer → token filters; index-time vs search-time analysis
- [ ] `text` vs `keyword`, multi-fields, `dynamic` mapping dangers, mapping explosion
- [ ] Query context (scoring) vs filter context (cached, no scoring); `bool` query: must/should/filter/must_not
- [ ] **BM25** scoring and what affects it
- [ ] Shards, replicas, segments, refresh interval, translog, merges, near-real-time search
- [ ] Why deep pagination is expensive
- [ ] Nested vs object vs join fields
- [ ] Index templates, aliases, ILM (hot/warm/cold/delete)
- [ ] Cluster health (green/yellow/red), shard allocation, `_cat` APIs
- [ ] Bulk indexing performance tuning (refresh off, batch sizing)
- [ ] Postgres full-text search (tsvector, GIN, `ts_rank`, `pg_trgm`) and where it stops being enough
- [ ] Search index as a derived view: dual-write problem, eventual consistency, rebuild-from-scratch strategy
- [ ] Polling sync vs CDC vs event-driven sync (preview of the mega project's Kafka indexer)
- [ ] Reading large tables without loading them into memory (cursors, keyset pagination vs `OFFSET`)

**Break it**
- Index with dynamic mapping, find the mis-typed fields, then fix with a reindex.
- Search with the wrong analyzer and see zero results; debug with `/analyze`.
- Go yellow/red on purpose by removing a node, then recover.
- Update and delete rows in Postgres and measure how long ES stays wrong; make the verify endpoint catch it.
- Drop the ES index and rebuild it fully from Postgres while the API keeps serving, using an alias swap.
- Compare `OFFSET 100000` vs keyset pagination in Postgres, and `from/size` vs `search_after` in ES.

**Done when:** I can explain why a specific document ranks where it does and fix the ranking.

---

## Project 10: Load Balancer & Scaling Patterns (System Design)

**Goal:** Understand how traffic is distributed and how systems survive failures, by building a load balancer myself, then using real ones.

**Stack:** Node.js (several identical backend instances + a custom LB) → then Nginx and HAProxy in Docker. Postgres (raw SQL via `pg`, primary + streaming replica) as the shared state behind all instances. Redis only if needed for shared state demos.

**What to build**
- **Backend instance** that returns its own instance ID, with controllable latency and failure (`/slow`, `/fail`)
- **Custom L7 load balancer in Node.js** (HTTP proxy) with pluggable algorithms:
  - Round robin, weighted round robin, least connections, random / power-of-two-choices
  - IP hash and **consistent hashing** (with virtual nodes, and show what happens when a node is added or removed)
- **Active health checks** and **passive health checks** (eject on N failures, re-add after recovery)
- **Circuit breaker**, **retry with budget**, **timeouts**, **request hedging** (optional)
- **Sticky sessions** (cookie-based) and why stateless designs avoid them
- **Graceful draining** when removing a backend
- **Rate limiting at the edge**
- Same scenarios rebuilt with **Nginx** (`upstream`, `least_conn`, `ip_hash`, `max_fails`) and **HAProxy** (L4 vs L7 modes, stats page)
- **Thundering herd and cascading failure** simulation script
- Benchmarks with `autocannon` or `k6` comparing algorithms

**Postgres (raw SQL) angle**
- All backend instances share one Postgres; a `requests_log` table records which instance served each request, so traffic distribution is provable with `GROUP BY instance_id`
- A **counter / stock endpoint** that is correct only because of an atomic SQL update, showing why stateless instances need shared, safe state
- **Sessions in Postgres** vs sticky sessions; compare behaviour when an instance dies
- **Primary + streaming replica**: reads go to the replica, writes to the primary (read/write splitting in the app); then try **HAProxy in TCP mode** in front of Postgres
- **Replication lag demo**: write then immediately read from the replica (read-your-writes problem) and fix it (read-from-primary window, or a lag check with `pg_last_wal_replay_lsn()`)
- **Connection pooling across N instances** and PgBouncer (`max_connections` maths)
- **DB-aware health checks**: `/ready` fails when the DB is down; see how the LB reacts and avoid ejecting every instance at once
- **Manual failover drill**: promote the replica and repoint the app

**Concept checklist**
- [ ] L4 vs L7 load balancing; reverse proxy vs forward proxy vs API gateway
- [ ] Algorithm trade-offs: when least-connections beats round robin (variable request cost)
- [ ] Consistent hashing: why it minimises remapping; use in caches and sharding
- [ ] Health checking: active vs passive, flapping, slow-start
- [ ] Horizontal vs vertical scaling; stateless services and externalising state
- [ ] Timeouts, retries, idempotency, retry storms, backoff + jitter
- [ ] Circuit breaker states (closed, open, half-open), bulkheads, load shedding, backpressure
- [ ] Connection pooling, keep-alive, HTTP/1.1 vs HTTP/2 at the proxy
- [ ] SSL/TLS termination vs passthrough
- [ ] Global vs local balancing (DNS, anycast, GeoDNS: concept only)
- [ ] CAP trade-offs and availability maths (99.9% vs 99.99%, serial vs parallel availability)
- [ ] Read replicas, replication lag, read-your-writes and monotonic reads
- [ ] Connection pools multiplied by instances, and pooling at the proxy layer
- [ ] Single point of failure analysis: the LB, the DB, the pooler, and what failover costs
- [ ] Shared-nothing app tier vs shared database bottleneck (where scaling actually stops)

**Break it**
- Kill 1 of 3 backends mid-load-test and measure error rate with and without health checks.
- Make one backend slow (not dead) and compare round robin vs least-conn latency.
- Add a node to a consistent-hash ring vs a modulo-hash setup and count the remapped keys.
- Add backend instances until Postgres becomes the bottleneck and show that more backends make things worse.
- Stop the primary during load; compare behaviour with and without a replica, and with a health check that depends on the DB.
- Measure replication lag under write load and find a read that returns stale data.

**Done when:** I can whiteboard a highly available, horizontally scaled architecture and justify each component.

---

## Project 11 (Mega): Flash-Sale / Ticket-Booking Backend

**Goal:** Combine everything into one realistic system where the hard problem is *many users fighting for limited stock*. This naturally exercises caching, locks, queues, events, search, and scaling.

**Why this domain:** overselling, duplicate payments, traffic spikes, and eventual consistency are exactly the problems these technologies exist to solve.

### Architecture

```
                         ┌──────────────┐
   Clients ───────────►  │ Nginx / HAProxy│  (P10: LB, TLS, rate limit)
                         └──────┬───────┘
                                │
                         ┌──────▼───────┐
                         │  API Gateway │  (auth, routing, idempotency keys)
                         └──┬───┬───┬───┘
        ┌───────────────────┘   │   └──────────────────┐
 ┌──────▼──────┐        ┌───────▼──────┐        ┌──────▼──────┐
 │ Catalog Svc │        │ Booking Svc  │        │ Payment Svc │
 │ (events,    │        │ (inventory,  │        │ (fake PSP,  │
 │  search)    │        │  reservation)│        │  webhooks)  │
 └──────┬──────┘        └───────┬──────┘        └──────┬──────┘
        │                       │                      │
   Elasticsearch     Redis (stock, locks,        Kafka events
   (P9)              rate-limit, cache) (P1,P2)  (P4, P5)
                                │
                      Kafka topic: bookings.*, payments.*
                                │
        ┌───────────────────────┼────────────────────────┐
 ┌──────▼──────┐        ┌───────▼──────┐        ┌────────▼───────┐
 │Notification │        │ Expiry/Report│        │ Search Indexer │
 │ Worker      │        │ Workers      │        │ (Kafka → ES)   │
 │ (BullMQ P3) │        │ (BullMQ P3)  │        │                │
 └─────────────┘        └──────────────┘        └────────────────┘

  Everything: Dockerised (P6) → Kubernetes + HPA (P7)
  Everything: metrics + traces + logs (P8)
```

**Postgres (raw SQL) is the system of record for every service** (it sits behind each box above):
- Database (or schema) per service: `catalog` (events, venues, seats, ticket_types), `booking` (reservations, bookings, outbox), `payment` (payments, refunds, inbox), `notification` (notification_log)
- Redis holds *temporary* truth (holds, counters, caches); Postgres holds *final* truth. Any Redis state must be rebuildable from SQL
- Outbox and inbox tables in every service, plus a saga state table
- Seat inventory protected by constraints (unique `(event_id, seat_id)` on active bookings, `CHECK` constraints) so even a bug in Redis can't oversell
- Reporting queries with CTEs, window functions, and materialized views refreshed by BullMQ jobs
- Plain-SQL migrations per service, run as a Kubernetes Job

### How each project is used

| Project | Role in the mega project |
|---|---|
| Postgres (raw SQL) | System of record per service: constraints as the last line of defence, outbox/inbox, saga state, reports. Redis, ES, and Kafka-derived data must be rebuildable from it |
| 1. Redis structures | Event/stock cache, hot-event leaderboard, seat bitmaps, geo "events near me" |
| 2. Redis advanced | Atomic stock decrement (Lua), seat-hold locks, rate limiting, idempotency keys, sessions |
| 3. BullMQ | Delayed "release unpaid reservation after 10 min", email/SMS notifications, nightly reports |
| 4. Kafka basics | Event backbone: `booking.created`, `payment.succeeded`, `booking.expired`, keyed by `bookingId` |
| 5. Kafka reliable | Outbox pattern, saga for booking → payment → confirmation, DLT, idempotent consumers, schemas |
| 6. Docker | One image per service, Compose for local dev |
| 7. Kubernetes | Manifests/Helm chart, HPA on booking service, rolling updates under load |
| 8. Observability | RED dashboards per service, distributed traces across HTTP **and Kafka/BullMQ** (propagate trace context in message headers), SLO alerts |
| 9. Elasticsearch | Event search, filters, autocomplete, facets; fed by Kafka indexer |
| 10. Load balancing | Edge LB, health checks, circuit breakers between services, chaos testing |

### Core flows to implement
1. **Search & browse events** (ES-backed, Redis-cached hot results)
2. **Reserve seats**: atomic hold in Redis with TTL; reject on conflict; rate limited per user
3. **Pay**: idempotent payment API; emits events to Kafka
4. **Confirm or expire**: saga completes booking, or BullMQ delayed job releases the hold
5. **Notify**: consumer enqueues email/SMS jobs
6. **Index**: Kafka consumer keeps Elasticsearch in sync with catalog changes
7. **Admin reports**: scheduled BullMQ jobs aggregate data into daily reports

### Build phases
| Phase | Scope | Outcome |
|---|---|---|
| A | Postgres schema + booking service + Redis (Lua stock, holds, rate limit) | No overselling under concurrency, even if Redis is wrong |
| B | Kafka events + saga + outbox + DLT | Consistent state across services |
| C | BullMQ workers (expiry, notifications, reports) | Reliable background work |
| D | Catalog service + Elasticsearch + indexer | Fast search kept in sync |
| E | Dockerise + Compose, then K8s manifests/Helm | One-command deploy |
| F | Observability: metrics, traces across Kafka/BullMQ, dashboards, alerts | Debuggable system |
| G | LB + circuit breakers + HPA + load and chaos tests | Proven resilience |

### Acceptance tests (the real "done")
- [ ] 10,000 concurrent buyers for 500 tickets: **exactly 500** confirmed, zero oversold
- [ ] Kill a booking pod, a Kafka broker, and the Redis primary during the test: no data loss, no duplicate charges
- [ ] Duplicate `POST /pay` with the same idempotency key charges once
- [ ] Unpaid holds auto-release after the TTL, and the seat becomes bookable again
- [ ] A slow request can be traced from the gateway through Kafka to the notification job in one trace
- [ ] A new event appears in search within a few seconds of creation
- [ ] HPA scales booking pods up under load and back down after
- [ ] `FLUSHALL` on Redis mid-run: stock and holds are rebuilt from Postgres with no oversell
- [ ] SQL invariant checks pass after the chaos test: confirmed bookings = paid payments = issued tickets, no seat booked twice, no orphan outbox rows
- [ ] The Elasticsearch index can be dropped and fully rebuilt from Postgres

---

## Extra: topics to consider after the first 11

Not part of this roadmap yet, but natural follow-ups: PostgreSQL internals (indexes, MVCC, query plans), gRPC and Protobuf, RabbitMQ (compare with Kafka), API gateway patterns (Kong/Envoy), service mesh basics, Terraform/IaC, CI/CD pipelines, MongoDB sharding, WebSockets at scale, and a distributed tracing deep-dive on tail sampling.

---

## Progress tracker

- [ ] 1. Redis Data Structures & Caching
- [ ] 2. Redis Advanced Toolkit
- [ ] 3. BullMQ Job Engine
- [ ] 4. Kafka Fundamentals
- [ ] 5. Kafka Reliable Pipeline
- [ ] 6. Docker
- [ ] 7. Kubernetes
- [ ] 8. Observability Stack
- [ ] 9. Elasticsearch
- [ ] 10. Load Balancer & Scaling Patterns
- [ ] 11. Mega Project
