module Main where

import Safe.Coerce (coerce)

data Maybe a = Nothing | Just a

newtype Fix f = Fix (f (Fix f))
newtype Fix2 f = Fix2 (f (Fix2 f))

-- Infinite recursive newtype unwrapping MUST terminate with PossiblyInfiniteCoercibleInstance
bad :: Fix Maybe -> Fix2 Maybe
bad = coerce
