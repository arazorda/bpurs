module Main where

class Default a | -> a where
  defaultVal :: a

instance Default Int where
  defaultVal = 42

-- Empty determinant commits to `Int`, failing unification against `String`
bad :: String
bad = defaultVal
