# Every EVIDENCE row in REPORT.md has exactly 4 cells. Run: awk -f reports/removed-member-message/evidence-cells.awk reports/removed-member-message/REPORT.md
/^## EVIDENCE/ {on=1; next}
on && /^\|/ { line=$0; sub(/\r$/,"",line); n=gsub(/\|/,"|",line)-1; if (n!=4) {bad++; print "row " NR ": " n " cells"} }
END { print (bad ? "EVIDENCE FAIL " bad " malformed rows" : "EVIDENCE ok every row has 4 cells"); exit (bad?1:0) }
