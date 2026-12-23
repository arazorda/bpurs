module Main where

class C i o | i -> o where
  c :: i -> o

instance C Int String where
  c _ = "committed-on-Int"

-- Commits on input `Int` via fundep `i -> o`, then surfaces output mismatch (Boolean vs String) via TypesDoNotUnify
bad :: Boolean
bad = c 42
