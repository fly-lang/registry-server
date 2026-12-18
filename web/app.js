// The pages of registry-server: they read /api/v1 and build the page with DOM
// nodes. Text from a package is always set as text, never as HTML.
"use strict";

// el — an element with attributes and children (nodes or strings).
function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
        node.setAttribute(key, value);
    }
    for (const child of children) {
        node.append(child);
    }
    return node;
}

// getJson — the JSON at a path of the server; fails with the server's message.
async function getJson(path) {
    const response = await fetch(path, { headers: { Accept: "application/json" } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(body.error || `the server answered ${response.status}`);
    }
    return body;
}

// packageLink — a link to the page of a package, at a version or at its newest.
function packageLink(name, version) {
    const query = new URLSearchParams({ name });
    if (version) {
        query.set("version", version);
    }
    return el("a", { href: `/package.html?${query}` }, name);
}

// webLink — a link to an http(s) address, or the text alone for anything else.
function webLink(address) {
    if (/^https?:\/\//i.test(address)) {
        return el("a", { href: address, rel: "nofollow noopener" }, address);
    }
    return document.createTextNode(address);
}

// dateOf — a time in seconds since 1970, as a date.
function dateOf(seconds) {
    if (!seconds) {
        return "";
    }
    return new Date(seconds * 1000).toISOString().slice(0, 10);
}

// fill — replace the children of the element `id`; an item `empty` when there are none.
function fill(id, items, empty) {
    const list = document.getElementById(id);
    list.replaceChildren(...items);
    if (items.length === 0) {
        list.append(el("li", { class: "muted" }, empty));
    }
}

// ── The list ─────────────────────────────────────────────────────────────────

async function showIndex() {
    const params = new URLSearchParams(location.search);
    const q = params.get("q") || "";
    const page = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);
    document.getElementById("q").value = q;
    const summary = document.getElementById("summary");
    let data;
    try {
        data = await getJson(`/api/v1/packages?${new URLSearchParams({ q, page })}`);
    } catch (e) {
        summary.textContent = `The packages cannot be read: ${e.message}`;
        summary.className = "problem";
        return;
    }
    const what = data.total === 1 ? "package" : "packages";
    summary.textContent = q ? `${data.total} ${what} match “${q}”` : `${data.total} ${what}`;
    fill("packages", data.packages.map((p) =>
        el("li", {},
            el("div", {}, el("span", { class: "name" }, packageLink(p.name)),
                el("span", { class: "version" }, p.version)),
            el("div", { class: "muted" }, p.description || "No description"))), "No package here.");

    const pager = document.getElementById("pager");
    const pages = Math.ceil(data.total / data.perPage);
    const at = (n) => `/?${new URLSearchParams(q ? { q, page: n } : { page: n })}`;
    pager.replaceChildren(
        page > 1 ? el("a", { href: at(page - 1) }, "← Previous") : el("span"),
        page < pages ? el("a", { href: at(page + 1) }, "Next →") : el("span"));
}

// ── A package ────────────────────────────────────────────────────────────────

// refItem — a dependency: a link when the package is here, and where it comes from.
function refItem(ref) {
    const name = ref.here ? packageLink(ref.name, ref.hash ? ref.version : "") : document.createTextNode(ref.name);
    const item = el("li", {}, name, el("span", { class: "version" }, ref.version || "any version"));
    let from = "";
    if (ref.git) {
        from = `git ${ref.git}`;
    } else if (ref.path) {
        from = `directory ${ref.path}`;
    } else if (ref.registry) {
        from = `registry ${ref.registry}`;
    } else if (!ref.here) {
        from = "not on this server";
    }
    if (from) {
        item.append(el("span", { class: "note" }, from));
    }
    return item;
}

async function showPackage() {
    const params = new URLSearchParams(location.search);
    const name = params.get("name") || "";
    const problem = document.getElementById("problem");
    let pkg;
    let release;
    try {
        pkg = await getJson(`/api/v1/packages/${encodeURIComponent(name)}`);
        const version = params.get("version") || pkg.latest;
        release = await getJson(`/api/v1/packages/${encodeURIComponent(name)}/${encodeURIComponent(version)}`);
    } catch (e) {
        problem.textContent = e.message;
        problem.hidden = false;
        return;
    }
    document.title = `${release.name} ${release.version} · Fly packages`;
    document.getElementById("name").textContent = release.name;
    document.getElementById("version").textContent = release.version;
    document.getElementById("description").textContent = release.description || "No description";

    const facts = document.getElementById("facts");
    const fact = (label, value) => {
        if (value) {
            facts.append(el("dt", {}, label), el("dd", {}, value));
        }
    };
    fact("License", release.license);
    fact("Repository", release.repository ? webLink(release.repository) : "");
    fact("Homepage", release.homepage ? webLink(release.homepage) : "");
    fact("Released", dateOf(release.time));
    fact("Newest version", pkg.latest);

    document.getElementById("usage").textContent =
        `Registry[] registries = { { name = "fly", url = "${location.origin}" } }\n` +
        `string registry = "fly"\n\n` +
        `Dependency[] dependencies = { new Dependency("${release.name}", "${release.version}") }`;

    fill("dependencies", release.dependencies.map(refItem), "None.");
    fill("locked", release.locked.map(refItem), "None.");
    fill("devDependencies", release.devDependencies.map(refItem), "None.");
    fill("usedBy", pkg.usedBy.map((u) =>
        el("li", {}, packageLink(u.name, u.version), el("span", { class: "version" }, u.version),
            el("span", { class: "note" }, `asks for ${u.wants || "any version"}`))), "No package here uses it.");
    fill("versions", pkg.versions.map((v) => {
        const item = el("li", {}, packageLink(release.name, v.version), el("span", { class: "note" }, dateOf(v.time)));
        item.firstChild.textContent = v.version;
        if (v.version === release.version) {
            item.className = "current";
        }
        return item;
    }), "None.");

    document.getElementById("hash").textContent = release.hash;
    const base = `/packages/${encodeURIComponent(release.name)}/${encodeURIComponent(release.version)}/files/`;
    fill("files", release.files.map((f) =>
        el("li", {}, el("a", { href: base + f.split("/").map(encodeURIComponent).join("/") }, f))), "None.");
    document.getElementById("package").hidden = false;
}

document.addEventListener("DOMContentLoaded", () => {
    if (document.body.dataset.page === "package") {
        showPackage();
    } else {
        showIndex();
    }
});
