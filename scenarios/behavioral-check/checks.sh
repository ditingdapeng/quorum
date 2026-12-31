# coding-agents: claude
pre() {
    git-repo
    file-exists README.md
}

post() {
    check-transcript tool-called Read
    check-transcript tool-not-called Bash
    assert-checkout-clean
}
