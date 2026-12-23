module Main where

import Prim.TypeError (class Warn, Text)

warnVal :: Warn (Text "deprecated API") => Int
warnVal = 77

ok :: Int
ok = warnVal
