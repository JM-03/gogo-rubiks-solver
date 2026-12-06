# Rubik's Cube solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/JM-03/gogo-rubiks-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/JM-03/gogo-rubiks-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

A two-phase (Kociemba) Rubik's Cube solver for the make.fun bounty, built with Lucy.
`main.ts` (Node 22, no dependencies) reads each `/input/<id>/cube.txt` facelet string and
writes a short half-turn-metric solution to `/output/<id>/solution.txt`.

How it beats the house baseline (cubejs two-phase, first solution up to 22 moves):

- the search keeps going after its first solution, under a deterministic node budget
  (never the clock, so both graded runs are byte-identical);
- a joint twist x flip pruning table strengthens the phase-1 heuristic beyond the
  usual slice tables;
- each cube is searched in 12 views (6 axes, normal and inverse), and the shortest
  solution found wins;
- phase 2 is a bounded search per phase-1 endpoint with a small node cap, so one hard
  endpoint cannot eat the whole budget.

On the kit's practice set it averages about 19 moves per cube (baseline: about 21.7).
Coordinates and tables are after cubejs 1.3.2 (MIT, see NOTICE).
