module Main where

newtype Age = Age Int
  derive newtype (Eq)
