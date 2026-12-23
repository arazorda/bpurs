module Main where

import Safe.Coerce (coerce)
import Secret (Secret)

-- Secret's constructor is hidden -> Coercible Secret Int MUST be rejected
bad :: Secret -> Int
bad = coerce
