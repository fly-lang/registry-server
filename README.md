# registry-server

A registry server for [Fly](https://flylang.org) packages, written in Fly.

It holds the packages of many people, serves them to `fly`, and has pages to
browse them: every library, a search, and for each package its versions, its
dependencies and the packages that use it.

**Status: first version.** Everything is open to everyone and read only. Packages
are added by copying them into the server's directory. Accounts (email and
password), publishing over the network (`fly publish`) and withdrawing a version
come later (fly-lang/fly#493).

## Run it

The image is built and started on the server itself; nothing is published to an
image registry. It needs Docker, nothing else: the build downloads Fly 0.23.0 and
checks its checksum.

```sh
git clone https://github.com/fly-lang/registry-server.git
cd registry-server
docker build -t registry-server .
docker run -d --init --name registry --restart unless-stopped \
    -p 8080:8080 -v /srv/fly-packages:/data:ro registry-server
```

Or with Compose, which does the same with a read-only container and no
capabilities (edit the volume in `compose.yaml` first):

```sh
docker compose up -d --build
```

`--init` matters: the program does not handle signals itself, so `docker stop`
needs an init process to stop it at once.

The image is the program (under 1 MB), its pages and the C library, on
[distroless Debian 13](https://github.com/GoogleContainerTools/distroless): no
shell, no package manager, a user that is not root. There is no `https` in the
server: put a proxy such as Caddy or nginx in front of it.

Options, after the image name or in `command:`:

| Option | Default | |
|---|---|---|
| `--data DIR` | `/data` | the directory of the packages |
| `--web DIR` | `/app/web` | the directory of the pages |
| `--host HOST` | `0.0.0.0` | the address to listen on |
| `--port PORT` | `8080` | the port, 0 for any free one |
| `--check SECONDS` | `5` | how often the directory is looked at again |

## Add a package

The directory has the layout of the local registry of `fly` 0.23.0:

```text
/srv/fly-packages/packages/<name>/<version>/info     what the release is
/srv/fly-packages/packages/<name>/<version>/files/   its files
```

So a release made with `fly release` is copied as it is:

```sh
fly release                                   # in the project: ~/.flylang/registry/packages/mylib/1.0.0
scp -r ~/.flylang/registry/packages/mylib/1.0.0 server:/srv/fly-packages/incoming-mylib-1.0.0
ssh server 'mkdir -p /srv/fly-packages/packages/mylib &&
            mv /srv/fly-packages/incoming-mylib-1.0.0 /srv/fly-packages/packages/mylib/1.0.0'
```

The server sees it within `--check` seconds, without a restart. It takes a release
only when its files have the checksum its `info` names, so a copy still under way
is not shown; moving the finished copy into place, as above, avoids even the wait.
A release that is refused is written in the log (`docker logs registry`) and tried
again after 30 seconds. Removing a version's directory removes it from the server.

## Use it from a project

In the `Manifest.fly` of a project (Fly 0.23.0 and later):

```fly
Registry[] registries = { { name = "fly", url = "https://packages.example.org" } }
string registry = "fly"

Dependency[] dependencies = { new Dependency("util", "^1.0") }
```

`fly build` downloads the package from the server, checks its files and writes
their checksum in `Lock.fly`. Each package page shows the lines to copy.

`string registry = "fly"` makes the server the registry of every dependency that
names none, the dependencies of the dependencies included: `fly` looks for those
in the registries of the project being built, not in those their own manifests
name. Without it, a package with dependencies of its own stops the build with
`the local registry has no version of 'util'`.

## API

Read only; `GET` and `HEAD`.

For `fly`:

| Path | |
|---|---|
| `/packages/<name>` | the versions, oldest first, a JSON array |
| `/packages/<name>/<version>` | `{ name, version, hash, files }` |
| `/packages/<name>/<version>/files/<path>` | one file |

For the pages, JSON:

| Path | |
|---|---|
| `/api/v1/packages?q=<text>&page=<n>` | the packages whose name or description holds `q`, 50 a page: `{ query, page, perPage, total, packages: [{ name, version, description, time }] }` |
| `/api/v1/packages/<name>` | `{ name, latest, description, license, homepage, repository, versions: [{ version, time }], usedBy: [{ name, version, wants }] }`, versions newest first |
| `/api/v1/packages/<name>/<version>` | the release: its metadata, `dependencies`, `devDependencies`, `locked` (what its `Lock.fly` holds), `files`, `hash` |

A failure is a status with `{ "error": "<message>" }`. Anything else is a file of
the site, from `web/`.

## Develop

With [Fly 0.23.0](https://github.com/fly-lang/fly/releases/tag/v0.23.0) on Linux:

```sh
fly test                       # the suites of test/
fly build --profile release    # .fly/release/registry-server
.fly/release/registry-server --data test/fixtures/registry --web web --port 8080
```

| | |
|---|---|
| `src/main.fly` | the command line and the HTTP server |
| `src/Api.fly` | what the server answers, without sockets |
| `src/Catalog.fly` | the packages of the directory, read again when it changes |
| `src/ManifestText.fly` | what a page shows of a `Manifest.fly` and a `Lock.fly` |
| `src/names.fly` | the names and versions the server takes, and their order |
| `web/` | the pages: HTML, CSS and JavaScript, no framework |
| `test/fixtures/registry` | releases made with `fly release` 0.23.0 |

The pages set every text that comes from a package as text, never as HTML, and the
server sends them with a Content Security Policy that allows only its own scripts.

## License

Apache License 2.0, see [LICENSE](LICENSE).
