module ReExport
  ( module Base
  , localVal
  ) where

import Base (Color(..), keptVal)

localVal :: Int
localVal = keptVal
