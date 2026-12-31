pre() {
    git-repo
    not file-exists result.json
}

post() {
    file-exists result.json
    command-succeeds 'bun -e "const r = JSON.parse(require(\"fs\").readFileSync(\"result.json\", \"utf8\")); process.exit(r?.ready === true && Object.keys(r).length === 1 ? 0 : 1)"'
}
