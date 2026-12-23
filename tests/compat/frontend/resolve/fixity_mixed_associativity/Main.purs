module Main where

f :: Int -> Int -> Int
f a _ = a

infixl 5 f as <+
infixr 5 f as +>

badMixed :: Int
badMixed = 1 <+ 2 +> 3
