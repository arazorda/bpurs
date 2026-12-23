module Main where

negate :: Int -> Int
negate n = n

-- In PureScript 0.15.17, `-2147483648` in expression position parses as `negate 2147483648`,
-- so `2147483648` triggers `IntOutOfRange` (contrast with pattern & type-level `-2147483648`).
badMinIntExpr :: Int
badMinIntExpr = -2147483648
