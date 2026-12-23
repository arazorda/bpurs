module Main where

data Box a = Box a

class Helper a where
  help :: a -> Int

instance Helper String where
  help _ = 100

class C a where
  runC :: a -> Int

instance Helper a => C (Box a) where
  runC (Box x) = help x
else instance C a where
  runC _ = 42

-- `Box String` commits to first branch and satisfies `Helper String` -> 100
okFirst :: Int
okFirst = runC (Box "ok")

-- `Int` is Apart from `Box a`, so it falls through to `else instance C a` -> 42
okElse :: Int
okElse = runC 99
