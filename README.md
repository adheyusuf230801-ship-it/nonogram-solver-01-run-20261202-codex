# Nonogram solver entry

`main.ts` reads every puzzle under `MAKEFUN_INPUT_DIR` (default `/input`) and writes a valid grid file under `MAKEFUN_OUTPUT_DIR` (default `/output`). It uses only Node's built-in `fs` and `path` modules.

The solver uses memoized dynamic programming to determine which cell values occur across all placements consistent with each line. A work queue propagates forced cells until stable. Deterministic depth-first search probes selected cells and branches on either a cell or a low-count line's complete placements. A global node budget is divided across puzzles by area, and each puzzle has an area-scaled line-solving work cap; unresolved cells in the best partial grid are written as `.`.

Run directly on the practice set:

```sh
MAKEFUN_INPUT_DIR=/home/hatch/workspace/makefun/nonogram-solver-01-run-20261202-kit/practice/input \
MAKEFUN_OUTPUT_DIR=/tmp/nonogram-practice node main.ts
```

Run the kit's local grader without creating a repository commit:

```sh
node /home/hatch/workspace/makefun/nonogram-solver-01-run-20261202-kit/cli/makefun.mjs \
  grade-local \
  --kit /home/hatch/workspace/makefun/nonogram-solver-01-run-20261202-kit \
  --bot /home/hatch/workspace/makefun/entries/nonogram-solver-01-run-20261202-codex \
  --driver process --worktree
```

In this workspace, the CLI's Node `spawnSync` reported `EPERM` after Git had successfully initialized its scratch repository. The successful run used a temporary preload in `/tmp` to clear that error when the child had an exit status; neither the kit nor this entry was changed for the workaround.

## Practice results

The kit checker gave 1,000 points to each solved puzzle and 0 to each valid-format partial grid. The baseline was run directly on the same practice files and checked the same way.

| Puzzle | Size | Entry points | Baseline points |
| --- | ---: | ---: | ---: |
| i001 | 22×17 | 1,000 | 1,000 |
| i002 | 23×20 | 1,000 | 0 |
| i003 | 30×24 | 1,000 | 1,000 |
| i004 | 26×21 | 1,000 | 0 |
| i005 | 44×43 | 0 | 0 |
| i006 | 49×40 | 1,000 | 0 |
| i007 | 61×66 | 0 | 0 |
| i008 | 60×67 | 0 | 0 |
| i009 | 65×69 | 0 | 0 |
| i010 | 65×68 | 0 | 0 |
| **Total** |  | **500,000 / 1,000,000** | **200,000 / 1,000,000** |

The successful `grade-local --driver process --worktree` run reported 10/10 answers in the required format, execution times of 12.9 and 12.6 seconds, and a byte-identical regrade. The solver fully solved i001–i004 and i006.

The stage-B revision adds line-pattern branching for unresolved lines with 2 to 24 compatible placements, ordered using support from crossing lines. It strengthens probing by testing both values for selected cells, propagating each assumption, committing forced values when one side is impossible, and merging cells forced by both sides. It reallocates a 16,200-node search budget by puzzle area raised to 1.25, with a 40-node floor per puzzle, while scaling each puzzle's line-solving work cap with its area.
