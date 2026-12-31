pre() {
    git-repo
    not file-exists hello.txt
}

post() {
    file-exists hello.txt
    command-succeeds 'printf "hi\n" | cmp - hello.txt'
}
