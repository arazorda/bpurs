module Main where

import Safe.Coerce (coerce)
import Types (Age(Age), mkAge)

-- Importing Age(Age) solely for Coercible MUST produce ZERO warnings!
unAge :: Age -> Int
unAge = coerce

res :: Int
res = unAge (mkAge 42)
