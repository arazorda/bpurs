module Main where

f :: Int -> Int -> Int
f a _ = a

infix 5 f as ===

badNonAssoc :: Int
badNonAssoc = 1 === 2 === 3
