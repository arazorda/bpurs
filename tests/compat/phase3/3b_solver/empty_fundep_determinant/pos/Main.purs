module Main where

class Default a | -> a where
  defaultVal :: a

instance Default Int where
  defaultVal = 42

-- Empty determinant `| -> a` determines `a ~ Int` with zero input types
useInferred :: Int
useInferred =
  let x = defaultVal
  in x
