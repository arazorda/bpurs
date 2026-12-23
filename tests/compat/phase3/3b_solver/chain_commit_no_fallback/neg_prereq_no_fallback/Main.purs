module Main where

data Box a = Box a

class Helper a where
  help :: a -> Int

class C a where
  runC :: a -> Int

instance Helper a => C (Box a) where
  runC (Box x) = help x
else instance C a where
  runC _ = 0

-- Commits to `C (Box a)` on head match; missing prerequisite `Helper Int` MUST NOT fall back to `else`
bad :: Int
bad = runC (Box 1)
