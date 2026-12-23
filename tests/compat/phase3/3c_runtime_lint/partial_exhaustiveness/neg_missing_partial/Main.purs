module Main where

data Color = Red | Green | Blue

-- Non-exhaustive pattern match without Partial constraint MUST fail
onlyRed :: Color -> Int
onlyRed Red = 1
