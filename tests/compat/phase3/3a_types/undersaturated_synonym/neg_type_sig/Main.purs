module Main where

type PairSyn a b = { fst :: a, snd :: b }

bad :: PairSyn Int -> Int
bad _ = 0
