module Main where

class C a b where
  c :: a -> b -> Int

instance instA :: C Int b where
  c _ _ = 1

instance instB :: C a String where
  c _ _ = 2

bad :: Int
bad = c 1 "hi"
