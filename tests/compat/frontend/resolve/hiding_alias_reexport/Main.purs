module Main where

import Base hiding (hiddenVal)
import Base as B
import ReExport as RE

hiddenVal :: Int
hiddenVal = 1

useHiding :: Int
useHiding = hiddenVal

useAlias :: Int
useAlias = B.hiddenVal

useReExport :: Color
useReExport = RE.Red

useLocal :: Int
useLocal = RE.localVal
