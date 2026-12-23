module BenchTarget
  ( computeChecksum
  , formatSummary
  ) where

import Prelude

import Data.Array as Array
import Data.Foldable (foldl)
import Data.Int (toNumber)
import Data.Maybe (fromMaybe)
import Data.String as String

-- | Leaf module mutated during the 1-module body-edit incremental benchmark.
-- | Keeping its exported type signatures stable exercises body-only recompilation.
computeChecksum :: Array Int -> Int
computeChecksum xs =
  foldl (\acc x -> ((acc * 31) + x) + 7) 17 xs

formatSummary :: String -> Array Int -> String
formatSummary label xs =
  let
    total = computeChecksum xs
    count = Array.length xs
    firstVal = fromMaybe 0 (Array.head xs)
    ratio = toNumber total / toNumber (max 1 count)
  in
    String.trim label <> ": n=" <> show count <> " head=" <> show firstVal <> " sum=" <> show total <> " avg=" <> show ratio
